package com.reform.platform.modules.asset.service;

import com.reform.platform.common.Values;
import com.reform.platform.modules.asset.mapper.StudioHistoryMapper;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class StudioHistoryService {
    private final AssetQueryService assets;
    private final StudioHistoryMapper history;

    public StudioHistoryService(AssetQueryService assets, StudioHistoryMapper history) {
        this.assets = assets;
        this.history = history;
    }

    public Map<String, Object> snapshot(String asset, String selected, String task, String user) {
        var result = assets.asset(asset, user);
        var versions =
                history.anchors(asset, selected, task).stream().map(assets::version).toList();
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
