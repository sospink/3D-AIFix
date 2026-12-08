package com.reform.platform.modules.asset.service;

import com.reform.platform.common.Values;
import com.reform.platform.modules.asset.mapper.AssetCatalogMapper;
import com.reform.platform.modules.asset.vo.AssetCatalogSummary;
import com.reform.platform.modules.auth.service.Access;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;

/** Complete-project filters with bounded metadata responses, independent of file-byte access. */
@Service
public class AssetCatalogService {
    private static final Set<String> STAGES =
            Set.of(
                    "ALL",
                    "boundary_pending",
                    "plan_pending",
                    "review_pending",
                    "rejected",
                    "archived",
                    "running");
    private final AssetCatalogMapper mapper;
    private final Access access;

    public AssetCatalogService(AssetCatalogMapper mapper, Access access) {
        this.mapper = mapper;
        this.access = access;
    }

    public Map<String, Object> list(
            String projectId,
            String q,
            String source,
            String stage,
            int page,
            int size,
            String user) {
        access.view(projectId, user);
        Values.page(page);
        Values.size(size);
        if (!Set.of("ALL", "SCAN", "LOCAL_IMPORT").contains(source) || !STAGES.contains(stage))
            throw Values.bad("资产来源或阶段筛选不支持");
        long total = mapper.count(projectId, Values.like(q), source, stage);
        var rows = mapper.page(projectId, Values.like(q), source, stage, size, (page - 1) * size);
        List<String> versions =
                rows.stream()
                        .map(row -> text(row, "current_version_id"))
                        .filter(id -> id != null)
                        .toList();
        var files =
                versions.isEmpty()
                        ? Map.<String, List<Map<String, Object>>>of()
                        : mapper.files(versions).stream()
                                .collect(Collectors.groupingBy(row -> text(row, "version_id")));
        List<Map<String, Object>> items = new ArrayList<>();
        for (var row : rows) {
            var item = Values.camel(row);
            item.remove("currentAnalysisJson");
            item.remove("latestPlanDraft");
            item.remove("latestPlanId");
            item.remove("latestPlanStatus");
            item.remove("viewStage");
            item.remove("previewVersionKind");
            item.put("sourceType", "SCAN".equals(row.get("source_type")) ? "真实扫描" : "本地导入");
            String versionId = text(row, "current_version_id");
            item.put(
                    "summary",
                    summary(
                            row,
                            versionId == null
                                    ? List.of()
                                    : files.getOrDefault(versionId, List.of())));
            items.add(item);
        }
        return Values.page(items, total, page, size);
    }

    private static AssetCatalogSummary summary(
            Map<String, Object> row, List<Map<String, Object>> files) {
        String version = text(row, "current_version_id"), kind = text(row, "preview_version_kind");
        var candidates =
                files.stream()
                        .filter(
                                file ->
                                        Set.of("source", "canonical", "candidate", "preview")
                                                .contains(file.get("file_role")))
                        .filter(
                                file ->
                                        Set.of("obj", "stl", "glb", "ply")
                                                .contains(file.get("format_name")))
                        .toList();
        var preview =
                candidates.stream()
                        .min(
                                java.util.Comparator.comparingInt(
                                        file ->
                                                "preview".equals(file.get("file_role"))
                                                        ? 0
                                                        : ("glb".equals(file.get("format_name"))
                                                                ? 1
                                                                : 2)))
                        .orElse(candidates.isEmpty() ? null : candidates.getFirst());
        AssetCatalogSummary.PreviewFile model =
                preview == null
                        ? null
                        : new AssetCatalogSummary.PreviewFile(
                                text(preview, "id"),
                                text(preview, "asset_id"),
                                version,
                                text(preview, "file_role"),
                                text(preview, "original_name"),
                                text(preview, "format_name"),
                                ((Number) preview.get("byte_size")).longValue(),
                                text(preview, "sha256"),
                                "/api/v1/files/" + preview.get("id") + "/content");
        var analysis = Values.object(row.get("current_analysis_json"));
        Object dimensionValue = Values.object(analysis.get("bounds")).get("dimensions");
        List<Double> dimensions =
                dimensionValue instanceof List<?> values
                                && values.size() == 3
                                && values.stream()
                                        .allMatch(
                                                value ->
                                                        value instanceof Number number
                                                                && Double.isFinite(
                                                                        number.doubleValue()))
                        ? values.stream().map(value -> ((Number) value).doubleValue()).toList()
                        : null;
        var draft = Values.object(row.get("latest_plan_draft"));
        var latest =
                row.get("latest_plan_id") == null
                        ? null
                        : new AssetCatalogSummary.LatestPlan(
                                text(row, "latest_plan_id"),
                                text(row, "latest_plan_status"),
                                text(draft, "strategy"));
        return new AssetCatalogSummary(
                text(row, "view_stage"),
                dimensions,
                analysis.isEmpty() ? null : version,
                model == null ? null : version,
                model == null ? null : kind,
                model,
                latest);
    }

    private static String text(Map<String, Object> row, String key) {
        return row.get(key) == null ? null : row.get(key).toString();
    }
}
