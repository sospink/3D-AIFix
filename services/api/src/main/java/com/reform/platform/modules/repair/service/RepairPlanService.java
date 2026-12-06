package com.reform.platform.modules.repair.service;

import com.reform.platform.common.Values;
import com.reform.platform.modules.asset.mapper.AssetMapper;
import com.reform.platform.modules.asset.service.AssetQueryService;
import com.reform.platform.modules.asset.service.WorkflowQueueService;
import com.reform.platform.modules.asset.vo.WorkflowResults.PlanRequested;
import com.reform.platform.modules.asset.vo.WorkflowResults.TaskReference;
import com.reform.platform.modules.auth.service.Access;
import com.reform.platform.modules.reference.service.VersionContextService;
import com.reform.platform.modules.repair.mapper.RepairPlanMapper;
import com.reform.platform.modules.task.domain.TaskStatus;
import com.reform.platform.modules.task.mapper.TaskRunMapper;
import com.reform.platform.modules.template.service.RepairTemplateService;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** AI plan drafts and explicit human approval, bound to immutable input/context snapshots. */
@Service
public class RepairPlanService {
    private final AssetMapper assetMapper;
    private final RepairPlanMapper repairPlanMapper;
    private final TaskRunMapper taskRunMapper;
    private final Access access;
    private final VersionContextService contexts;
    private final RepairTemplateService templates;
    private final boolean harnessEnabled;
    private final AssetQueryService queries;
    private final WorkflowQueueService queueService;

    public RepairPlanService(
            AssetMapper assetMapper,
            RepairPlanMapper repairPlanMapper,
            TaskRunMapper taskRunMapper,
            Access access,
            VersionContextService contexts,
            RepairTemplateService templates,
            @Value("${app.harness-enabled:false}") boolean harnessEnabled,
            AssetQueryService queries,
            WorkflowQueueService queueService) {
        this.assetMapper = assetMapper;
        this.repairPlanMapper = repairPlanMapper;
        this.taskRunMapper = taskRunMapper;
        this.access = access;
        this.contexts = contexts;
        this.templates = templates;
        this.harnessEnabled = harnessEnabled;
        this.queries = queries;
        this.queueService = queueService;
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public PlanRequested createPlan(String assetId, String goal, String user) {
        return createPlan(assetId, goal, null, null, user);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public PlanRequested createPlan(
            String assetId, String goal, String templateId, Object templateRevision, String user) {
        if (!harnessEnabled)
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Harness尚未启用");
        var asset = queries.lockAsset(assetId, user);
        access.edit(asset.get("projectId").toString(), user);
        if (goal == null || goal.isBlank() || goal.length() > 2000)
            throw Values.bad("修复目标不能为空且最多2000字");
        String version = asset.get("currentVersionId").toString();
        var v = queries.versionRow(version);
        if (!"READY".equals(v.get("status")) || v.get("analysis_json") == null)
            throw Values.conflict("当前版本尚无已完成的真实分析");
        if (queries.activeTask(assetId)) throw Values.conflict("资产仍有运行中的任务");
        String planId = id();
        Map<String, Object> analysis = Values.object(v.get("analysis_json"));
        var contextSnapshot = contexts.snapshot(version);
        var templateSnapshot =
                templates.snapshotForPlan(
                        asset.get("projectId").toString(), templateId, templateRevision, user);
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("projectId", asset.get("projectId"));
        payload.put("assetVersionId", version);
        payload.put("goal", goal);
        payload.put("analysis", compactAnalysis(analysis));
        payload.put("analysisSummary", "服务端网格分析：" + summary(analysis));
        payload.put("evidenceSource", "MESH_ANALYSIS");
        payload.put("contextRevision", contextSnapshot.get("revision"));
        payload.put("selectionContext", contextSnapshot.get("selectionContext"));
        payload.put("references", contextSnapshot.get("references"));
        if (templateSnapshot != null) payload.put("templateSnapshot", templateSnapshot);
        String task =
                queueService.queue(
                        "AGENT_PLAN",
                        user,
                        asset.get("projectId").toString(),
                        assetId,
                        version,
                        planId,
                        payload);
        repairPlanMapper.insertRepairPlan(
                planId,
                assetId,
                version,
                task,
                goal,
                user,
                now(),
                ((Number) (contextSnapshot.get("revision"))).intValue(),
                Values.encode(contextSnapshot.get("selectionContext")),
                Values.encode(contextSnapshot.get("references")),
                templateSnapshot == null ? null : Values.encode(templateSnapshot));
        access.audit(user, "PLAN_REQUESTED", planId);
        return new PlanRequested(planId, planId, task, "GENERATING");
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public TaskReference approve(
            String planId, boolean confirmed, Map<String, Object> parameters, String user) {
        var initial = repairPlanMapper.findPlanAsset(planId);
        if (initial.isEmpty()) throw Values.missing();
        var asset = queries.lockAsset(initial.getFirst().get("asset_id").toString(), user);
        access.edit(asset.get("projectId").toString(), user);
        var plans = repairPlanMapper.lockPlan(planId);
        if (plans.isEmpty()) throw Values.missing();
        var p = plans.getFirst();
        if (!confirmed) throw Values.bad("执行前必须确认适用假设");
        if (!p.get("input_version_id").equals(asset.get("currentVersionId")))
            throw Values.conflict("输入版本已变更，必须重新规划");
        Map<String, Object> draft = Values.object(p.get("draft_json"));
        Map<String, Object> chosen =
                parameters == null ? Values.object(draft.get("parameters")) : parameters;
        validateParameters(
                draft,
                chosen,
                Values.object(
                        queries.versionRow(p.get("input_version_id").toString())
                                .get("analysis_json")));
        if (p.get("status").equals("APPROVED")) {
            if (!Values.encode(chosen)
                    .equals(Values.encode(Values.object(p.get("approved_parameters_json")))))
                throw Values.conflict("已批准方案参数不可更改");
            var tasks = taskRunMapper.findRepairTasks(planId);
            if (!tasks.isEmpty())
                return new TaskReference(
                        tasks.getFirst().get("id").toString(),
                        tasks.getFirst().get("status").toString());
            throw Values.conflict("已批准方案缺少执行记录");
        }
        if (!p.get("status").equals("DRAFT")) throw Values.conflict("方案还未生成或已失效");
        int revision =
                p.get("context_revision") == null
                        ? 0
                        : ((Number) p.get("context_revision")).intValue();
        if (contexts.revision(p.get("input_version_id").toString()) != revision)
            throw Values.conflict("选区或参考资料已改变，请重新规划");
        var contextSnapshot = VersionContextService.fromPlan(p);
        if (contextSnapshot == null) throw Values.conflict("历史方案未记录上下文快照，请重新规划");
        VersionContextService.validateTarget(
                contextSnapshot,
                chosen,
                Values.object(
                        queries.versionRow(p.get("input_version_id").toString())
                                .get("analysis_json")));
        if (queries.activeTask(asset.get("id").toString())) throw Values.conflict("资产仍有运行中的任务");
        Map<String, Object> payload = queries.inputPayload(p.get("input_version_id").toString());
        payload.put("planId", planId);
        payload.put("strategy", draft.get("strategy"));
        payload.put("parameters", chosen);
        payload.put("assumptionsConfirmed", true);
        payload.put("contextRevision", contextSnapshot.get("revision"));
        payload.put("selectionContext", contextSnapshot.get("selectionContext"));
        payload.put("references", contextSnapshot.get("references"));
        if (p.get("template_snapshot_json") != null)
            payload.put("templateSnapshot", Values.object(p.get("template_snapshot_json")));
        String task =
                queueService.queue(
                        "REPAIR_MODEL",
                        user,
                        asset.get("projectId").toString(),
                        asset.get("id").toString(),
                        p.get("input_version_id").toString(),
                        planId,
                        payload);
        repairPlanMapper.approvePlan(Values.encode(chosen), user, now(), planId);
        assetMapper.markRepairing(now(), (String) (asset.get("id")));
        access.audit(user, "PLAN_APPROVED_AND_SUBMITTED", planId);
        return new TaskReference(task, TaskStatus.QUEUED.name());
    }

    public void validateParameters(
            Map<String, Object> draft,
            Map<String, Object> parameters,
            Map<String, Object> analysis) {
        if (analysis.get("automaticRepairBlockers") instanceof List<?> blockers
                && !blockers.isEmpty()) throw Values.conflict("当前网格存在阻止自动修复的结构问题，请查看分析诊断并先处理输入");
        if (analysis.get("diagnostics") instanceof List<?> diagnostics
                && diagnostics.stream()
                        .anyMatch(
                                raw ->
                                        raw instanceof Map<?, ?> item
                                                && Boolean.TRUE.equals(
                                                        item.get("blocksAutomaticRepair"))))
            throw Values.conflict("当前网格未通过自动修复输入检查，请先处理分析诊断");
        String strategy = String.valueOf(draft.get("strategy"));
        if (!Set.of("planar_patch_v1", "cylindrical_patch_v1", "mirror_patch_v1")
                .contains(strategy)) throw Values.conflict("该方案需人工评审，不能自动执行");
        boolean mirror = strategy.equals("mirror_patch_v1");
        Object eligibleStrategies =
                analysis.get(mirror ? "conditionalStrategies" : "supportedStrategies");
        if (!(eligibleStrategies instanceof List<?> supported) || !supported.contains(strategy))
            throw Values.conflict(mirror ? "当前分析不满足镜像条件候选的拓扑前提" : "当前实算分析不支持此方法");
        if (!Boolean.TRUE.equals(draft.get("requiresHumanConfirmation"))
                || Boolean.TRUE.equals(draft.get("usesGPU"))) throw Values.bad("方案不满足受控执行约束");
        if (parameters.keySet().stream()
                .anyMatch(key -> !Set.of("boundaryLoopId", "symmetryPlane").contains(key)))
            throw Values.bad("存在不支持的算法参数");
        List<?> loops = analysis.get("boundaryLoops") instanceof List<?> list ? list : List.of();
        Map<String, Object> selectedLoop = null;
        if (parameters.containsKey("boundaryLoopId")) {
            if (!(parameters.get("boundaryLoopId") instanceof String loopId) || loopId.isBlank())
                throw Values.bad("boundaryLoopId必须为有效边界ID");
            for (Object item : loops)
                if (item instanceof Map<?, ?> map && loopId.equals(map.get("id")))
                    selectedLoop = Values.object(map);
            if (selectedLoop == null) throw Values.bad("边界不属于当前分析");
        } else if (loops.size() > 1 && !mirror) throw Values.bad("存在多个边界，请明确选择boundaryLoopId");
        else if (loops.size() == 1) selectedLoop = Values.object(loops.getFirst());
        if (!mirror
                && selectedLoop != null
                && selectedLoop.get("methodEligibility") instanceof Map<?, ?> eligibility) {
            Object fit = eligibility.get(strategy);
            if (!(fit instanceof Map<?, ?> checked)
                    || !Boolean.TRUE.equals(checked.get("eligible")))
                throw Values.conflict("所选边界未通过该方法的实算拟合前提");
        }
        if (mirror) {
            if (loops.size() != 1) throw Values.bad("镜像条件候选必须来自单个简单边界，不能自动封闭其他开口");
            Map<String, Object> plane = Values.object(parameters.get("symmetryPlane"));
            if (!"user_confirmed".equals(plane.get("source"))
                    || !(plane.get("normal") instanceof List<?> normal)
                    || normal.size() != 3
                    || normal.stream()
                            .anyMatch(
                                    n ->
                                            !(n instanceof Number number)
                                                    || !Double.isFinite(number.doubleValue()))
                    || !(plane.get("offsetMm") instanceof Number offset)
                    || !Double.isFinite(offset.doubleValue())) throw Values.bad("镜像方法必须确认有效对称面");
            double length =
                    ((List<?>) plane.get("normal"))
                            .stream()
                                    .mapToDouble(n -> Math.pow(((Number) n).doubleValue(), 2))
                                    .sum();
            if (length < 1e-12) throw Values.bad("对称面法向量不能为零");
        }
    }

    private static Map<String, Object> compactAnalysis(Map<String, Object> analysis) {
        Map<String, Object> compact = new LinkedHashMap<>(analysis);
        if (analysis.get("boundaryLoops") instanceof List<?> loops)
            compact.put(
                    "boundaryLoops",
                    loops.stream()
                            .map(
                                    item -> {
                                        var loop = Values.object(item);
                                        loop.remove("points");
                                        loop.remove("vertexIndices");
                                        return loop;
                                    })
                            .toList());
        return compact;
    }

    private static String summary(Map<String, Object> analysis) {
        Map<String, Object> compact = compactAnalysis(analysis);
        String encoded = Values.encode(compact);
        return encoded.substring(0, Math.min(3500, encoded.length()));
    }

    private static String id() {
        return UUID.randomUUID().toString();
    }

    private static Timestamp now() {
        return Timestamp.from(Instant.now());
    }
}
