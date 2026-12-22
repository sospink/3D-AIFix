package com.reform.platform.modules.asset.service;

import com.reform.platform.common.Values;
import com.reform.platform.modules.asset.domain.CandidateQuality;
import com.reform.platform.modules.asset.domain.ScanPreset;
import com.reform.platform.modules.asset.dto.AssemblyRequest;
import com.reform.platform.modules.asset.dto.WorkingVersionRequest;
import com.reform.platform.modules.asset.entity.AssetVersionEntity;
import com.reform.platform.modules.asset.entity.WorkingVersionAction;
import com.reform.platform.modules.asset.mapper.AssetFileMapper;
import com.reform.platform.modules.asset.mapper.AssetMapper;
import com.reform.platform.modules.asset.mapper.AssetVersionMapper;
import com.reform.platform.modules.asset.mapper.WorkingVersionActionMapper;
import com.reform.platform.modules.asset.vo.AssemblyOptions;
import com.reform.platform.modules.asset.vo.WorkflowResults.VersionUploaded;
import com.reform.platform.modules.auth.service.Access;
import com.reform.platform.modules.project.domain.ProjectRole;
import com.reform.platform.modules.project.service.DownloadPolicyService;
import com.reform.platform.modules.repair.mapper.RepairPlanMapper;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/**
 * A version rollback is a new lineage edge and analysis, never mutation of old geometry or
 * archives.
 */
@Service
public class WorkingVersionService {
    private final AssetQueryService queries;
    private final AssetVersionMapper versions;
    private final AssetFileMapper files;
    private final AssetMapper assets;
    private final WorkingVersionActionMapper actions;
    private final RepairPlanMapper plans;
    private final WorkflowQueueService queue;
    private final DownloadPolicyService downloads;
    private final Access access;
    private final boolean assemblyEnabled;

    public WorkingVersionService(
            AssetQueryService queries,
            AssetVersionMapper versions,
            AssetFileMapper files,
            AssetMapper assets,
            WorkingVersionActionMapper actions,
            RepairPlanMapper plans,
            WorkflowQueueService queue,
            DownloadPolicyService downloads,
            Access access,
            @Value("${aifix.preset-mode:false}") boolean preset,
            @Value("${AIFIX_PRESET_ASSEMBLY_PATH:}") String assemblyPath) {
        this.queries = queries;
        this.versions = versions;
        this.files = files;
        this.assets = assets;
        this.actions = actions;
        this.plans = plans;
        this.queue = queue;
        this.downloads = downloads;
        this.access = access;
        this.assemblyEnabled = preset && !assemblyPath.isBlank();
    }

    @Transactional(readOnly = true)
    public AssemblyOptions assemblyOptions(String assetId, String version, String actor) {
        var asset = queries.asset(assetId, actor);
        String project = asset.get("projectId").toString();
        if (!assemblyEnabled
                || !version.equals(asset.get("currentVersionId"))
                || !access.isProjectActive(project)
                || torsoSource(assetId, version) == null)
            return new AssemblyOptions(false, false, List.of());
        if (!ProjectRole.editors().contains(access.projectRole(project, actor)))
            throw Values.forbidden();
        downloads.requireCategories(project, Set.of("WORKING", "SOURCE"), actor);
        return new AssemblyOptions(true, true, assets.matchingFragments(project, ScanPreset.ARM));
    }

    private String torsoSource(String id, String version) {
        var v = versions.selectById(version);
        if (v == null
                || !id.equals(v.getAssetId())
                || !"CANONICAL".equals(v.getKind())
                || !"READY".equals(v.getStatus())
                || !"torso".equals(ScanPreset.role(Values.object(v.getAnalysisJson())))
                || v.getSourceVersionId() == null) return null;
        var original = versions.selectById(v.getSourceVersionId());
        if (original == null
                || !id.equals(original.getAssetId())
                || !"SOURCE".equals(original.getKind())
                || !"READY".equals(original.getStatus())) return null;
        var file = executableFile(original.getId(), "SOURCE");
        if (!id.equals(file.get("asset_id"))
                || !ScanPreset.TORSO.equals(file.get("sha256"))
                || !"glb".equals(file.get("format_name"))) return null;
        return original.getId();
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public VersionUploaded assemble(
            String assetId, String version, AssemblyRequest input, String actor) {
        if (!assemblyEnabled) throw Values.conflict("未启用预置配准");
        var asset = queries.lockAsset(assetId, actor);
        String project = asset.get("projectId").toString();
        access.edit(project, actor);
        downloads.requireCategories(project, Set.of("WORKING", "SOURCE"), actor);
        String source = torsoSource(assetId, version);
        if (source == null) throw Values.conflict("请使用 Mesh 1221 主体扫描工作版本");
        if (input.fragmentAssetId() != null
                && assets.matchingFragments(project, ScanPreset.ARM).stream()
                        .noneMatch(fragment -> fragment.assetId().equals(input.fragmentAssetId())))
            throw Values.conflict("请选择同项目已分析的右前臂扫描件");
        return derive(
                assetId,
                new WorkingVersionRequest(
                        source, version, "PRESET_ASSEMBLY", input.requestId().toString(), null),
                actor,
                asset,
                input.fragmentAssetId());
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public VersionUploaded create(String assetId, WorkingVersionRequest request, String actor) {
        var asset = queries.lockAsset(assetId, actor);
        return derive(assetId, request, actor, asset, null);
    }

    private VersionUploaded derive(
            String assetId,
            WorkingVersionRequest request,
            String actor,
            Map<String, Object> asset,
            String fragmentId) {
        String project = asset.get("projectId").toString();
        access.edit(project, actor);
        String fingerprint =
                fragmentId == null
                        ? Values.encode(request)
                        : Values.encode(List.of(request, fragmentId));
        var previous = actions.find(assetId, request.requestId());
        if (!previous.isEmpty()) {
            var action = previous.getFirst();
            if (!actor.equals(action.actor) || !fingerprint.equals(action.requestJson))
                throw Values.conflict("相同请求标识不能用于其他工作版本操作");
            return new VersionUploaded(action.versionId, action.taskId, "ANALYZING");
        }
        if (!request.expectedCurrentVersionId().equals(asset.get("currentVersionId")))
            throw Values.conflict("当前工作版本已变化，请刷新后重新确认");
        if (queries.activeTask(assetId)) throw Values.conflict("资产仍有活动任务，请完成或取消后再创建工作版本");
        var source = queries.versionRow(request.sourceVersionId());
        if (!assetId.equals(source.get("asset_id"))) throw Values.missing();
        String kind = source.get("kind").toString();
        validateSource(source, request.operation());
        var input = executableFile(request.sourceVersionId(), kind);
        downloads.requireFile(input.get("id").toString(), actor);
        String format = input.get("format_name").toString();
        String units =
                "glb".equals(format)
                        ? "m"
                        : text(
                                source,
                                "source_units",
                                kind.equals("SOURCE") ? asset.get("units").toString() : "mm");
        String axis =
                "glb".equals(format)
                        ? "Y"
                        : text(
                                source,
                                "source_up_axis",
                                kind.equals("SOURCE") ? asset.get("upAxis").toString() : "Y");
        String versionId = UUID.randomUUID().toString();
        Timestamp now = Timestamp.from(Instant.now());
        AssetVersionEntity staging = new AssetVersionEntity();
        staging.setId(versionId);
        staging.setAssetId(assetId);
        staging.setKind("CANONICAL");
        staging.setSourceVersionId(request.sourceVersionId());
        staging.setStatus("ANALYZING");
        staging.setSourceUnits(units);
        staging.setSourceUpAxis(axis);
        staging.setCreatedAt(now);
        versions.insert(staging);
        files.insertAssetFile(
                UUID.randomUUID().toString(),
                assetId,
                versionId,
                null,
                null,
                "canonical",
                input.get("original_name").toString(),
                format,
                ((Number) input.get("byte_size")).longValue(),
                input.get("sha256").toString(),
                input.get("object_key").toString(),
                true,
                now);
        assets.updateCurrentSource(versionId, units, axis, now, assetId);
        plans.invalidateAssetPlans(assetId);
        var payload = queries.inputPayload(versionId);
        if ("CANDIDATE".equals(kind) || "CANONICAL".equals(kind))
            payload.put("generatedInput", true);
        payload.put("workingOperation", request.operation());
        payload.put("derivedFromVersionId", request.sourceVersionId());
        if (request.preprocessing() != null)
            payload.put("preprocessing", request.preprocessing().payload());
        if ("PRESET_ASSEMBLY".equals(request.operation())) {
            payload.put("presetAssembly", ScanPreset.INPUTS);
            if (fragmentId == null) payload.put("builtinReference", true);
            else payload.put("fragmentAssetId", fragmentId);
        }
        String taskId =
                queue.queue("ANALYZE_MODEL", actor, project, assetId, versionId, null, payload);
        WorkingVersionAction action = new WorkingVersionAction();
        action.assetId = assetId;
        action.requestId = request.requestId();
        action.actor = actor;
        action.requestJson = fingerprint;
        action.operation = request.operation();
        action.sourceVersionId = request.sourceVersionId();
        action.versionId = versionId;
        action.taskId = taskId;
        action.createdAt = now;
        actions.insert(action);
        access.audit(actor, "WORKING_VERSION_" + request.operation(), versionId);
        return new VersionUploaded(versionId, taskId, "ANALYZING");
    }

    private Map<String, Object> executableFile(String versionId, String kind) {
        var available =
                files.findPublishedVersionFiles(versionId).stream()
                        .filter(
                                file ->
                                        (kind.equals("SOURCE")
                                                        ? Set.of("source")
                                                        : kind.equals("CANDIDATE")
                                                                ? Set.of("candidate", "preview")
                                                                : Set.of("canonical", "preview"))
                                                .contains(file.get("file_role")))
                        .filter(
                                file ->
                                        Set.of("obj", "stl", "ply", "glb", "zip")
                                                .contains(file.get("format_name")))
                        .toList();
        if (available.isEmpty()) throw Values.conflict("所选版本没有可处理的模型文件");
        if (kind.equals("CANONICAL") || kind.equals("CANDIDATE")) {
            var canonical =
                    available.stream()
                            .filter(file -> kind.equalsIgnoreCase(file.get("file_role").toString()))
                            .findFirst();
            if (canonical.isPresent()) return canonical.get();
        }
        return available.stream()
                .filter(file -> "glb".equals(file.get("format_name")))
                .findFirst()
                .orElse(available.getFirst());
    }

    private static void validateSource(Map<String, Object> source, String operation) {
        String kind = source.get("kind").toString(), status = source.get("status").toString();
        if (!Set.of("SOURCE", "CANONICAL", "CANDIDATE").contains(kind)
                || !Set.of("READY", "ADOPTED").contains(status))
            throw Values.conflict("所选版本尚未完成或已被驳回，不能作为工作输入");
        if ("CONTINUE_REPAIR".equals(operation) && !kind.equals("CANDIDATE"))
            throw Values.bad("继续修复需要选择已检查的候选版本");
        if ("RESTORE_INPUT".equals(operation) && kind.equals("CANDIDATE"))
            throw Values.bad("恢复输入需要选择原始模型或历史工作版本");
        if (kind.equals("CANONICAL") && source.get("analysis_json") == null)
            throw Values.conflict("所选工作版本尚未完成分析");
        if (kind.equals("CANDIDATE"))
            CandidateQuality.requireUsable(Values.object(source.get("quality_json")));
    }

    private static String text(Map<String, Object> value, String key, String fallback) {
        return value.get(key) == null ? fallback : value.get(key).toString();
    }
}
