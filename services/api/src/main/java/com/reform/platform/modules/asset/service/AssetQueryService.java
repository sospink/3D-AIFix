package com.reform.platform.modules.asset.service;

import com.reform.platform.common.Values;
import com.reform.platform.modules.asset.mapper.AssetFileMapper;
import com.reform.platform.modules.asset.mapper.AssetMapper;
import com.reform.platform.modules.asset.mapper.AssetVersionMapper;
import com.reform.platform.modules.auth.service.Access;
import com.reform.platform.modules.reference.service.VersionContextService;
import com.reform.platform.modules.repair.mapper.RepairPlanMapper;
import com.reform.platform.modules.review.mapper.ReviewDecisionMapper;
import com.reform.platform.modules.task.mapper.TaskRunMapper;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;

/** Reads and source-version binding used by the workflow; it never mutates business state. */
@Service
public class AssetQueryService {
    private final AssetMapper assetMapper;
    private final AssetVersionMapper assetVersionMapper;
    private final AssetFileMapper assetFileMapper;
    private final RepairPlanMapper repairPlanMapper;
    private final ReviewDecisionMapper reviewDecisionMapper;
    private final TaskRunMapper taskRunMapper;
    private final Access access;
    private final VersionContextService contexts;

    public AssetQueryService(
            AssetMapper assetMapper,
            AssetVersionMapper assetVersionMapper,
            AssetFileMapper assetFileMapper,
            RepairPlanMapper repairPlanMapper,
            ReviewDecisionMapper reviewDecisionMapper,
            TaskRunMapper taskRunMapper,
            Access access,
            VersionContextService contexts) {
        this.assetMapper = assetMapper;
        this.assetVersionMapper = assetVersionMapper;
        this.assetFileMapper = assetFileMapper;
        this.repairPlanMapper = repairPlanMapper;
        this.reviewDecisionMapper = reviewDecisionMapper;
        this.taskRunMapper = taskRunMapper;
        this.access = access;
        this.contexts = contexts;
    }

    public Map<String, Object> asset(String id, String user) {
        var rows = assetMapper.findVisibleAsset(id);
        if (rows.isEmpty()) throw Values.missing();
        var result = Values.camel(rows.getFirst());
        access.view(result.get("projectId").toString(), user);
        result.put(
                "sourceType", "SCAN".equals(rows.getFirst().get("source_type")) ? "真实扫描" : "本地导入");
        return result;
    }

    public Map<String, Object> list(String projectId, String q, int page, int size, String user) {
        access.view(projectId, user);
        Values.page(page);
        Values.size(size);
        Long total = assetMapper.countAssets(projectId, Values.like(q));
        var rows = assetMapper.findAssetsPage(projectId, Values.like(q), size, (page - 1) * size);
        return Values.page(Values.camelList(rows), total, page, size);
    }

    public Map<String, Object> detail(String assetId, String user) {
        var result = asset(assetId, user);
        var versions =
                assetVersionMapper.findAssetVersions(assetId).stream().map(this::version).toList();
        FrozenQualityEvaluation.attach(versions);
        result.put("versions", versions);
        attachAppearanceSummary(result, versions);
        result.put(
                "plans",
                repairPlanMapper.findAssetPlans(assetId).stream().map(this::planRow).toList());
        result.put("tasks", Values.camelList(taskRunMapper.findAssetTasks(assetId)));
        result.put("decisions", Values.camelList(reviewDecisionMapper.findAssetDecisions(assetId)));
        return result;
    }

    static void attachAppearanceSummary(
            Map<String, Object> result, List<Map<String, Object>> versions) {
        var current =
                versions.stream()
                        .filter(version -> version.get("id").equals(result.get("currentVersionId")))
                        .findFirst()
                        .orElse(Map.of());
        var source = Values.object(Values.object(current.get("analysis")).get("source"));
        var appearance = Values.object(Values.object(current.get("quality")).get("appearance"));
        boolean textures =
                Boolean.TRUE.equals(source.get("texturesPreserved"))
                        || Boolean.TRUE.equals(appearance.get("texturesPreserved"));
        result.put("geometryOnly", !textures);
        result.put("texturesPreserved", textures);
    }

    public Map<String, Object> version(Map<String, Object> row) {
        var result = Values.camel(row);
        result.put(
                "analysis",
                row.get("analysis_json") == null ? null : Values.object(row.get("analysis_json")));
        result.put(
                "quality",
                row.get("quality_json") == null ? null : Values.object(row.get("quality_json")));
        result.remove("analysisJson");
        result.remove("qualityJson");
        result.put(
                "files",
                assetFileMapper.findPublishedVersionFiles((String) (row.get("id"))).stream()
                        .map(this::fileRow)
                        .toList());
        result.put("contextRevision", contexts.revision(row.get("id").toString()));
        return result;
    }

    public Map<String, Object> fileRow(Map<String, Object> row) {
        Map<String, Object> result = new LinkedHashMap<>();
        for (String key :
                List.of("id", "asset_id", "version_id", "byte_size", "sha256", "created_at"))
            result.putAll(Values.camel(Map.of(key, row.get(key))));
        result.put("role", row.get("file_role"));
        result.put("name", row.get("original_name"));
        result.put("format", row.get("format_name"));
        result.put("contentUrl", "/api/v1/files/" + row.get("id") + "/content");
        return result;
    }

    public Map<String, Object> plan(String id, String user) {
        var rows = repairPlanMapper.findPlan(id);
        if (rows.isEmpty()) throw Values.missing();
        asset(rows.getFirst().get("asset_id").toString(), user);
        return planRow(rows.getFirst());
    }

    public Map<String, Object> planRow(Map<String, Object> row) {
        var result = Values.camel(row);
        result.put("assetVersionId", row.get("input_version_id"));
        result.put(
                "draft",
                row.get("draft_json") == null ? null : Values.object(row.get("draft_json")));
        result.remove("draftJson");
        if (row.get("task_id") != null) {
            var jobs = taskRunMapper.findTask((String) (row.get("task_id")));
            if (!jobs.isEmpty()) {
                result.put("taskStatus", jobs.getFirst().get("status"));
                var provenance = Values.object(jobs.getFirst().get("payload"));
                for (String key : List.of("autoRecognition", "recognitionSnapshot"))
                    if (provenance.containsKey(key)) result.put(key, provenance.get(key));
                result.put("errorCode", jobs.getFirst().get("error_code"));
            }
        }
        var repairs = taskRunMapper.findRepairTaskIds((String) (row.get("id")));
        result.put("repairTaskId", repairs.isEmpty() ? null : repairs.getFirst().get("id"));
        result.put(
                "approvedParameters",
                row.get("approved_parameters_json") == null
                        ? null
                        : Values.object(row.get("approved_parameters_json")));
        result.remove("approvedParametersJson");
        result.put(
                "templateSnapshot",
                row.get("template_snapshot_json") == null
                        ? null
                        : Values.object(row.get("template_snapshot_json")));
        result.remove("templateSnapshotJson");
        result.remove("selectionContextJson");
        result.remove("referencesSnapshotJson");
        result.put("contextSnapshot", VersionContextService.fromPlan(row));
        return result;
    }

    public Map<String, Object> lockAsset(String id, String user) {
        var located = assetMapper.findAssetProject(id);
        if (located.isEmpty()) throw Values.missing();
        String project = located.getFirst().get("project_id").toString();
        access.lockProject(project);
        access.view(project, user);
        var rows = assetMapper.lockVisibleAsset(id);
        if (rows.isEmpty()) throw Values.missing();
        return Values.camel(rows.getFirst());
    }

    public Map<String, Object> versionRow(String id) {
        var rows = assetVersionMapper.findVersion(id);
        if (rows.isEmpty()) throw Values.missing();
        return rows.getFirst();
    }

    public Map<String, Object> inputPayload(String versionId) {
        var version = versionRow(versionId);
        var a = assetMapper.findAssetRow((String) (version.get("asset_id")));
        var files = assetFileMapper.findInputFiles(versionId);
        if (files.isEmpty()) throw Values.conflict("版本缺少可执行输入");
        var file = files.getFirst();
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("assetVersionId", versionId);
        payload.put("inputFileId", file.get("id"));
        payload.put("inputFormat", file.get("format_name"));
        if (java.util.Set.of("CANONICAL", "CANDIDATE").contains(version.get("kind"))
                && java.util.Set.of("READY", "ADOPTED").contains(version.get("status"))) {
            payload.put("generatedInput", true);
        }
        boolean normalized = version.get("kind").equals("CANONICAL");
        boolean glb = "glb".equals(file.get("format_name"));
        payload.put(
                "units",
                glb
                        ? "m"
                        : version.get("source_units") != null
                                ? version.get("source_units")
                                : normalized ? "mm" : a.get("units"));
        payload.put(
                "upAxis",
                glb
                        ? "Y"
                        : version.get("source_up_axis") != null
                                ? version.get("source_up_axis")
                                : normalized ? "Y" : a.get("up_axis"));
        return payload;
    }

    public boolean activeTask(String assetId) {
        return taskRunMapper.countActiveAssetTasks(assetId) > 0;
    }
}
