package com.reform.platform.modules.task.service;

import com.reform.platform.common.Values;
import com.reform.platform.infrastructure.storage.ObjectStorageService;
import com.reform.platform.modules.asset.domain.FileRole;
import com.reform.platform.modules.asset.domain.MultiBoundaryPatch;
import com.reform.platform.modules.asset.domain.ScanPreset;
import com.reform.platform.modules.asset.domain.TopologyCleanup;
import com.reform.platform.modules.asset.domain.VersionKind;
import com.reform.platform.modules.asset.mapper.AssetFileMapper;
import com.reform.platform.modules.asset.mapper.AssetMapper;
import com.reform.platform.modules.asset.mapper.AssetVersionMapper;
import com.reform.platform.modules.asset.service.AssetFileService;
import com.reform.platform.modules.asset.service.ModelFiles;
import com.reform.platform.modules.asset.vo.WorkflowResults.ArtifactUploaded;
import com.reform.platform.modules.auth.service.Access;
import com.reform.platform.modules.reference.service.VersionContextService;
import com.reform.platform.modules.repair.mapper.RepairPlanMapper;
import com.reform.platform.modules.repair.service.WorkflowService;
import com.reform.platform.modules.task.domain.TaskType;
import com.reform.platform.modules.task.mapper.TaskRunMapper;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

/** Lease-bound executor input, artifacts and publication; completion joins the task transaction. */
@Service
public class TaskArtifactService {
    private final AssetMapper assetMapper;
    private final AssetVersionMapper assetVersionMapper;
    private final AssetFileMapper assetFileMapper;
    private final RepairPlanMapper repairPlanMapper;
    private final TaskRunMapper taskRunMapper;
    private final Access access;
    private final ObjectStorageService storage;
    private final VersionContextService contexts;
    private final AssetFileService files;

    public TaskArtifactService(
            AssetMapper assetMapper,
            AssetVersionMapper assetVersionMapper,
            AssetFileMapper assetFileMapper,
            RepairPlanMapper repairPlanMapper,
            TaskRunMapper taskRunMapper,
            Access access,
            ObjectStorageService storage,
            VersionContextService contexts,
            AssetFileService files) {
        this.assetMapper = assetMapper;
        this.assetVersionMapper = assetVersionMapper;
        this.assetFileMapper = assetFileMapper;
        this.repairPlanMapper = repairPlanMapper;
        this.taskRunMapper = taskRunMapper;
        this.access = access;
        this.storage = storage;
        this.contexts = contexts;
        this.files = files;
    }

    public Map<String, Object> requireLease(String taskId, String leaseToken, Set<String> types) {
        var rows = taskRunMapper.lockActiveLease(taskId, leaseToken, now());
        if (rows.isEmpty() || !types.contains(rows.getFirst().get("task_type").toString()))
            throw Values.conflict("任务租约已失效、已取消或任务类型不匹配");
        return rows.getFirst();
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public WorkflowService.Download taskInput(String taskId, String lease) {
        var task = requireLease(taskId, lease, TaskType.geometryTypes());
        var payload = Values.object(task.get("payload"));
        var rows =
                assetFileMapper.findInputFile(
                        (String) (payload.get("inputFileId")),
                        (String) (task.get("input_version_id")));
        if (rows.isEmpty()) throw Values.conflict("输入版本文件不可用");
        var file = rows.getFirst();
        return new WorkflowService.Download(
                file.get("original_name").toString(),
                file.get("format_name").toString(),
                ((Number) file.get("byte_size")).longValue(),
                storage.open(file.get("object_key").toString()));
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public ArtifactUploaded artifact(String taskId, String lease, String role, MultipartFile file) {
        var task = requireLease(taskId, lease, TaskType.geometryTypes());
        if (!FileRole.workerArtifacts().contains(role)) throw Values.bad("不支持的产物角色");
        if (task.get("task_type").equals("ANALYZE_MODEL")
                && !FileRole.analysisArtifacts().contains(role)) throw Values.bad("分析任务不能发布候选");
        if (task.get("task_type").equals("REPAIR_MODEL")
                && !FileRole.repairArtifacts(Values.object(task.get("payload")).get("strategy"))
                        .contains(role)) throw Values.bad("修复任务不能替换规范化输入");
        if (assetFileMapper.countLeaseArtifacts(taskId, lease, role) > 0)
            throw Values.conflict("该任务尝试已上传此产物");
        Set<String> formats =
                switch (role) {
                    case "preview" -> Set.of("glb");
                    case "canonical", "candidate" -> Set.of("obj", "glb");
                    case "report" -> Set.of("json");
                    default -> Set.of("obj");
                };
        var data =
                ModelFiles.read(
                        file,
                        formats,
                        switch (role) {
                            case "report" -> 8L << 20;
                            case "preview" ->
                                    com.reform.platform.modules.asset.domain.ModelLimits
                                            .MAX_FILE_BYTES;
                            default ->
                                    com.reform.platform.modules.asset.domain.ModelLimits
                                            .ARTIFACT_BYTES;
                        });
        String fileId =
                files.saveFile(
                        task.get("asset_id").toString(), null, taskId, lease, role, data, false);
        return new ArtifactUploaded(fileId);
    }

    public void publish(Map<String, Object> task, String lease, Map<String, Object> result) {
        String type = task.get("task_type").toString();
        if (type.equals("AGENT_PLAN")) {
            var suggestion =
                    Values.object(Values.object(task.get("payload")).get("autoRecognition"));
            var proposal = Values.object(result.get("draft"));
            if (!suggestion.isEmpty()
                    && !"manual_review".equals(proposal.get("strategy"))
                    && !com.reform.platform.modules.repair.domain.MeasuredPlanOptions.allows(
                            suggestion,
                            proposal.get("strategy"),
                            Values.object(proposal.get("parameters"))))
                throw Values.bad("草案改变了已确认的识别范围或策略");
            if (task.get("plan_id") != null) {
                assetMapper.lockAssetIdentity((String) (task.get("asset_id")));
                var plans = repairPlanMapper.lockPlanForPublication((String) (task.get("plan_id")));
                if (plans.isEmpty()) throw Values.conflict("规划记录已不存在");
                var plan = plans.getFirst();
                int revision =
                        plan.get("context_revision") == null
                                ? 0
                                : ((Number) plan.get("context_revision")).intValue();
                boolean current =
                        contexts.revision(plan.get("input_version_id").toString()) == revision
                                && "GENERATING".equals(plan.get("status"));
                repairPlanMapper.publishPlanDraft(
                        Values.encode(result.get("draft")),
                        current ? "DRAFT" : "STALE",
                        (String) (task.get("plan_id")));
                access.audit("harness", "PLAN_DRAFT_CREATED", task.get("plan_id").toString());
            }
            return;
        }
        if (!Set.of("ANALYZE_MODEL", "REPAIR_MODEL").contains(type)) return;
        if (!task.get("input_version_id").equals(result.get("assetVersionId")))
            throw Values.bad("结果与任务输入版本不一致");
        if (!String.valueOf(result.get("kind"))
                .equals(type.equals("ANALYZE_MODEL") ? "MESH_ANALYSIS" : "MESH_REPAIR"))
            throw Values.bad("结果类型不一致");
        var artifacts = Values.object(result.get("artifacts"));
        Set<String> required =
                type.equals("ANALYZE_MODEL")
                        ? FileRole.analysisArtifacts()
                        : FileRole.repairArtifacts(
                                Values.object(task.get("payload")).get("strategy"));
        if (!artifacts.keySet().containsAll(required)
                || artifacts.keySet().stream().anyMatch(role -> !required.contains(role)))
            throw Values.bad("产物清单不完整或含未知角色");
        for (var artifact : artifacts.entrySet()) {
            if (!(artifact.getValue() instanceof String fileId)) {
                throw Values.bad("产物不属于当前任务租约");
            }
            int count =
                    assetFileMapper.countOwnedArtifacts(
                            fileId, (String) (task.get("id")), lease, artifact.getKey());
            if (count != 1) throw Values.bad("产物不属于当前任务租约");
        }
        Object analysis = type.equals("ANALYZE_MODEL") ? result.get("analysis") : null;
        Object quality = type.equals("REPAIR_MODEL") ? result.get("quality") : null;
        if (type.equals("ANALYZE_MODEL") && !(analysis instanceof Map<?, ?>)
                || type.equals("REPAIR_MODEL") && !(quality instanceof Map<?, ?>))
            throw Values.bad("缺少真实分析或质量报告");
        if (quality instanceof Map<?, ?> report) {
            var approved = Values.object(task.get("payload"));
            boolean multiTask = MultiBoundaryPatch.STRATEGY.equals(approved.get("strategy"));
            if (multiTask != MultiBoundaryPatch.STRATEGY.equals(report.get("strategy")))
                throw Values.bad("多孔修复报告与批准方案不符");
            if (multiTask) {
                MultiBoundaryPatch.requireBoundResult(
                        Values.object(report), Values.object(approved.get("parameters")));
                MultiBoundaryPatch.requireProtectedResult(
                        Values.object(report), Values.object(approved.get("selectionContext")));
            }
            boolean cleanupTask =
                    TopologyCleanup.STRATEGY.equals(
                            Values.object(task.get("payload")).get("strategy"));
            boolean cleanupReport = TopologyCleanup.STRATEGY.equals(report.get("strategy"));
            if (cleanupTask != cleanupReport) throw Values.bad("拓扑清理报告与批准策略不符");
            if (cleanupTask) TopologyCleanup.requireQuality(Values.object(report));
        }
        if (analysis instanceof Map<?, ?> rawAnalysis) {
            var expectedPreset = Values.object(task.get("payload")).get("presetAssembly");
            if (expectedPreset != null || rawAnalysis.containsKey("presetAssembly")) {
                var canonical = assetFileMapper.selectById(artifacts.get("canonical").toString());
                if (!ScanPreset.INPUTS.equals(expectedPreset)
                        || !ScanPreset.INPUTS.equals(rawAnalysis.get("presetAssembly"))
                        || !ScanPreset.TORSO.equals(
                                Values.object(rawAnalysis.get("source")).get("sha256"))
                        || canonical == null
                        || !ScanPreset.ASSEMBLY.equals(canonical.getSha256()))
                    throw Values.bad("预置配准结果与本次扫描件不一致");
            }
            if (!"MESH_ANALYSIS".equals(rawAnalysis.get("kind"))
                    || !"mm".equals(rawAnalysis.get("units"))
                    || !"Y".equals(rawAnalysis.get("upAxis"))
                    || !(rawAnalysis.get("vertexCount") instanceof Number vertices)
                    || vertices.intValue() < 3
                    || !(rawAnalysis.get("faceCount") instanceof Number faces)
                    || faces.intValue() < 1) throw Values.bad("网格分析缺少有效的规范化几何字段");
            if (rawAnalysis.get("assetVersionId") != null
                    && !task.get("input_version_id").equals(rawAnalysis.get("assetVersionId")))
                throw Values.bad("分析上下文版本不一致");
        }
        var a = assetMapper.lockCurrentAsset((String) (task.get("asset_id")));
        if (a.isEmpty()) throw Values.conflict("资产已不存在");
        if (!task.get("input_version_id").equals(a.getFirst().get("current_version_id")))
            throw Values.conflict("输入版本已过期，不发布旧结果");
        String version = id(),
                kind =
                        type.equals("ANALYZE_MODEL")
                                ? VersionKind.CANONICAL.name()
                                : VersionKind.CANDIDATE.name();
        if (analysis instanceof Map<?, ?>) {
            var normalized = Values.object(analysis);
            normalized.put("sourceAssetVersionId", task.get("input_version_id"));
            normalized.put("assetVersionId", version);
            analysis = normalized;
        }
        assetVersionMapper.insertReadyVersion(
                version,
                (String) (task.get("asset_id")),
                kind,
                (String) (task.get("input_version_id")),
                (String) (task.get("id")),
                analysis == null ? null : Values.encode(analysis),
                quality == null ? null : Values.encode(quality),
                now());
        assetFileMapper.publishLeaseFiles(version, (String) (task.get("id")), lease);
        assetVersionMapper.markInputReady((String) (task.get("input_version_id")));
        if (type.equals("ANALYZE_MODEL")) {
            assetMapper.adoptCanonicalVersion(version, now(), (String) (task.get("asset_id")));
            repairPlanMapper.invalidateOldInputPlans((String) (task.get("asset_id")), version);
        } else assetMapper.markAwaitingReview(now(), (String) (task.get("asset_id")));
        result.put("outputVersionId", version);
    }

    public void failed(Map<String, Object> task, String state) {
        if (task.get("asset_id") == null) return;
        if (task.get("plan_id") != null && task.get("task_type").equals("AGENT_PLAN"))
            repairPlanMapper.failGeneratingPlan(state, (String) (task.get("plan_id")));
        if (task.get("task_type").equals("ANALYZE_MODEL"))
            assetVersionMapper.failUnanalyzedVersion(
                    state, (String) (task.get("input_version_id")));
        if (Set.of("ANALYZE_MODEL", "REPAIR_MODEL").contains(task.get("task_type")))
            assetMapper.failCurrentAsset(
                    state,
                    now(),
                    (String) (task.get("asset_id")),
                    (String) (task.get("input_version_id")));
    }

    private static String id() {
        return UUID.randomUUID().toString();
    }

    private static Timestamp now() {
        return Timestamp.from(Instant.now());
    }
}
