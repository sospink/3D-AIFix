package com.reform.platform.modules.asset.service;

import com.reform.platform.common.Values;
import com.reform.platform.modules.asset.domain.ScanPreset;
import com.reform.platform.modules.asset.mapper.StudioHistoryMapper;
import com.reform.platform.modules.project.service.DownloadPolicyService;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class StudioHistoryService {
    private final AssetQueryService assets;
    private final StudioHistoryMapper history;
    private final DownloadPolicyService downloads;

    public StudioHistoryService(
            AssetQueryService assets,
            StudioHistoryMapper history,
            DownloadPolicyService downloads) {
        this.assets = assets;
        this.history = history;
        this.downloads = downloads;
    }

    public Map<String, Object> snapshot(String asset, String selected, String task, String user) {
        var result = assets.asset(asset, user);
        var anchors = new ArrayList<>(history.anchors(asset, selected, task));
        attachPresetSources(asset, result.get("projectId").toString(), user, anchors);
        var versions = anchors.stream().map(assets::version).toList();
        FrozenQualityEvaluation.attach(versions);
        var ids = versions.stream().map(v -> v.get("id").toString()).toList();
        var tasks =
                ids.isEmpty() ? List.<Map<String, Object>>of() : history.currentTasks(asset, ids);
        var plans =
                tasks.stream()
                        .map(t -> t.get("plan_id"))
                        .filter(Objects::nonNull)
                        .map(Object::toString)
                        .distinct()
                        .toList();
        result.put("versions", versions);
        AssetQueryService.attachAppearanceSummary(result, versions);
        result.put("tasks", Values.camelList(tasks));
        result.put(
                "plans",
                ids.isEmpty()
                        ? List.of()
                        : history.currentPlans(asset, plans, ids).stream()
                                .map(assets::planRow)
                                .toList());
        result.put(
                "decisions",
                ids.isEmpty() ? List.of() : Values.camelList(history.decisions(asset, ids)));
        return result;
    }

    /** Resolve the original of the selected assembly, not the asset's newest unrelated upload. */
    private void attachPresetSources(
            String asset, String project, String user, List<Map<String, Object>> anchors) {
        var requested =
                anchors.stream()
                        .map(v -> v.get("preset_source_version_id"))
                        .filter(Objects::nonNull)
                        .map(Object::toString)
                        .distinct()
                        .toList();
        if (requested.isEmpty()) return;
        var effective = Values.object(downloads.get(project, user).get("effective"));
        var sources =
                Boolean.TRUE.equals(effective.get("SOURCE"))
                        ? history.presetSources(asset, requested, ScanPreset.TORSO)
                        : List.<Map<String, Object>>of();
        var ids = sources.stream().map(row -> row.get("id")).toList();
        for (var row : anchors) {
            if (!ids.contains(row.get("preset_source_version_id")))
                row.remove("preset_source_version_id");
        }
        for (var source : sources) {
            if (anchors.stream().noneMatch(v -> v.get("id").equals(source.get("id"))))
                anchors.add(source);
        }
        anchors.sort(
                Comparator.<Map<String, Object>, String>comparing(
                                v -> v.get("created_at").toString())
                        .thenComparing(v -> v.get("id").toString()));
    }

    public Map<String, Object> page(
            String asset, String kind, String exclude, int page, int size, String user) {
        assets.asset(asset, user);
        Values.page(page);
        Values.size(size);
        long offset = (long) (page - 1) * size;
        if (kind.equals("tasks"))
            return Values.page(
                    Values.camelList(history.tasks(asset, exclude, size, offset)),
                    history.taskCount(asset, exclude),
                    page,
                    size);
        if (kind.equals("files")) {
            var rows =
                    history.fileVersions(asset, size, offset).stream()
                            .map(assets::version)
                            .toList();
            return Values.page(rows, history.versionCount(asset, false), page, size);
        }
        if (!Set.of("versions", "candidates").contains(kind)) throw Values.bad("未知历史记录类型");
        boolean candidates = kind.equals("candidates");
        return Values.page(
                Values.camelList(history.versions(asset, candidates, size, offset)),
                history.versionCount(asset, candidates),
                page,
                size);
    }
}
