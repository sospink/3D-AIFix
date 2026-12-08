package com.reform.platform.modules.repair.service;

import com.reform.platform.common.Values;
import com.reform.platform.modules.asset.service.AssetQueryService;
import com.reform.platform.modules.asset.vo.WorkflowResults.PlanRequested;
import com.reform.platform.modules.auth.service.Access;
import com.reform.platform.modules.project.service.DownloadPolicyService;
import com.reform.platform.modules.reference.service.VersionContextService;
import com.reform.platform.modules.repair.dto.RepairFeedbackRequest;
import com.reform.platform.modules.repair.entity.RepairFeedbackAction;
import com.reform.platform.modules.repair.mapper.RepairFeedbackMapper;
import com.reform.platform.modules.task.mapper.TaskRunMapper;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/** New reviewed draft from terminal execution evidence; never re-executes or rewrites a task. */
@Service
public class RepairFeedbackService {
    private final AssetQueryService assets;
    private final Access access;
    private final TaskRunMapper tasks;
    private final RepairFeedbackMapper feedback;
    private final RepairPlanService plans;
    private final VersionContextService contexts;
    private final DownloadPolicyService downloads;

    public RepairFeedbackService(
            AssetQueryService assets,
            Access access,
            TaskRunMapper tasks,
            RepairFeedbackMapper feedback,
            RepairPlanService plans,
            VersionContextService contexts,
            DownloadPolicyService downloads) {
        this.assets = assets;
        this.access = access;
        this.tasks = tasks;
        this.feedback = feedback;
        this.plans = plans;
        this.contexts = contexts;
        this.downloads = downloads;
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public PlanRequested create(String assetId, RepairFeedbackRequest request, String user) {
        var asset = assets.lockAsset(assetId, user);
        access.edit(asset.get("projectId").toString(), user);
        downloads.requireCategories(
                asset.get("projectId").toString(), Set.of("CANDIDATE", "REPORT"), user);
        String encoded = Values.encode(request);
        var existing = feedback.findRequest(assetId, request.requestId());
        if (!existing.isEmpty()) {
            var previous = existing.getFirst();
            if (!user.equals(previous.actor) || !encoded.equals(previous.requestJson))
                throw Values.conflict("相同请求标识不能用于其他反馈");
            return new PlanRequested(
                    previous.planId, previous.planId, previous.taskId, "GENERATING");
        }
        var rows = tasks.findExecutionTask(request.parentTaskId());
        if (rows.isEmpty() || !assetId.equals(rows.getFirst().get("asset_id")))
            throw Values.missing();
        var parent = rows.getFirst();
        if (!"REPAIR_MODEL".equals(parent.get("task_type"))
                || !Set.of("COMPLETED", "FAILED").contains(parent.get("status")))
            throw Values.conflict("只能对已完成或明确失败的修复任务反馈；未知或取消任务不可自动重试");
        String version = asset.get("currentVersionId").toString();
        if (!version.equals(parent.get("input_version_id"))) throw Values.conflict("前次修复不属于当前输入版本");
        var payload = Values.object(parent.get("payload"));
        if (!(payload.get("contextRevision") instanceof Number revision)
                || revision.intValue() != contexts.revision(version))
            throw Values.conflict("选区或参考资料已改变，请基于新上下文重新规划");
        if (!feedback.findParent(request.parentTaskId()).isEmpty())
            throw Values.conflict("该任务已有反馈草案，请继续查看原草案");
        var lineage = feedback.findPlan(String.valueOf(parent.get("plan_id")));
        int round = lineage.isEmpty() ? 1 : lineage.getFirst().roundNumber + 1;
        if (round > 2) throw Values.conflict("该轮修复已达到两次反馈上限，请人工复核输入与先验");
        String root = lineage.isEmpty() ? request.parentTaskId() : lineage.getFirst().rootTaskId;
        Map<String, Object> evidence = new LinkedHashMap<>();
        evidence.put("parentTaskId", request.parentTaskId());
        evidence.put("rootTaskId", root);
        evidence.put("round", round);
        evidence.put("assetVersionId", version);
        evidence.put("contextRevision", revision.intValue());
        evidence.put("status", parent.get("status"));
        evidence.put("strategy", payload.get("strategy"));
        evidence.put("parameters", payload.get("parameters"));
        evidence.put("errorCode", parent.get("error_code"));
        var result = Values.object(parent.get("result_json"));
        if ("COMPLETED".equals(parent.get("status"))
                && (!(result.get("quality") instanceof Map<?, ?> quality) || quality.isEmpty()))
            throw Values.conflict("前次任务缺少真实质量报告，不能作为改进依据");
        evidence.put("quality", result.get("quality"));
        if (payload.get("templateSnapshot") != null)
            evidence.put("templateSnapshot", payload.get("templateSnapshot"));
        evidence.put("source", "PERSISTED_REPAIR_TASK_RESULT");
        if (Values.encode(evidence).length() > 96_000)
            throw Values.conflict("前次检查报告超过反馈上下文预算，请人工复核");
        var created = plans.createFeedbackPlan(assetId, request.goal(), evidence, user);
        RepairFeedbackAction action = new RepairFeedbackAction();
        action.assetId = assetId;
        action.requestId = request.requestId();
        action.actor = user;
        action.requestJson = encoded;
        action.parentTaskId = request.parentTaskId();
        action.rootTaskId = root;
        action.roundNumber = round;
        action.planId = created.id();
        action.taskId = created.taskId();
        action.evidenceJson = Values.encode(evidence);
        action.createdAt = Timestamp.from(Instant.now());
        feedback.insert(action);
        access.audit(user, "REPAIR_FEEDBACK_REQUESTED", created.id());
        return created;
    }
}
