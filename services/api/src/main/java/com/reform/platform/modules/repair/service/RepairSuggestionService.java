package com.reform.platform.modules.repair.service;

import com.reform.platform.common.Values;
import com.reform.platform.modules.asset.service.AssetQueryService;
import com.reform.platform.modules.asset.vo.WorkflowResults.PlanRequested;
import com.reform.platform.modules.auth.service.Access;
import com.reform.platform.modules.reference.service.VersionContextService;
import com.reform.platform.modules.repair.domain.RepairRecognition;
import com.reform.platform.modules.repair.dto.SuggestionPlanRequest;
import com.reform.platform.modules.repair.entity.RepairSuggestion;
import com.reform.platform.modules.repair.mapper.RepairSuggestionMapper;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class RepairSuggestionService {
    private final RepairSuggestionMapper records;
    private final AssetQueryService assets;
    private final VersionContextService contexts;
    private final RepairPlanService plans;
    private final Access access;
    private final boolean preset;

    public RepairSuggestionService(
            RepairSuggestionMapper records,
            AssetQueryService assets,
            VersionContextService contexts,
            RepairPlanService plans,
            Access access,
            @Value("${aifix.preset-mode:false}") boolean preset) {
        this.records = records;
        this.assets = assets;
        this.contexts = contexts;
        this.plans = plans;
        this.access = access;
        this.preset = preset;
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Map<String, Object> current(String asset, String version, String user) {
        var bundle = contexts.bundle(asset, version, user);
        var record = records.findCurrent(version, ((Number) bundle.get("revision")).intValue());
        return record == null ? null : view(record);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Map<String, Object> recognize(String asset, String version, String user) {
        return recognize(asset, version, null, user);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Map<String, Object> recognize(
            String asset, String version, String previousPlanId, String user) {
        var analysis = lockCurrentAnalysis(asset, version, user);
        int revision = contexts.revision(version);
        var record = records.findCurrent(version, revision);
        if (previousPlanId != null) {
            var previous =
                    records.selectOne(
                            new com.baomidou.mybatisplus.core.conditions.query.QueryWrapper<
                                            RepairSuggestion>()
                                    .eq("version_id", version)
                                    .eq("plan_id", previousPlanId));
            if (previous == null || !asset.equals(previous.assetId)) throw Values.missing();
            if (!Objects.equals(previous.appliedRevision, revision))
                throw Values.conflict("选区已改变，请刷新当前建议");
            if (assets.activeTask(asset)) throw Values.conflict("等待当前任务结束后再调整方案");
        }
        if (record != null && (previousPlanId == null || record.contextRevision == revision))
            return view(record);
        var saved = Values.object(contexts.snapshot(version).get("selectionContext"));
        var result =
                RepairRecognition.classify(
                        analysis, VersionContextService.list(saved.get("selections")), preset);
        record = new RepairSuggestion();
        record.id = UUID.randomUUID().toString();
        record.assetId = asset;
        record.versionId = version;
        record.contextRevision = revision;
        record.suggestionJson = Values.encode(result);
        record.createdBy = user;
        record.createdAt = Timestamp.from(Instant.now());
        records.insert(record);
        access.audit(user, "REPAIR_SUGGESTION_CREATED", record.id);
        return view(record);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public PlanRequested generate(
            String asset, String version, String id, SuggestionPlanRequest input, String user) {
        var analysis = lockCurrentAnalysis(asset, version, user);
        var record = records.selectById(id);
        if (record == null || !asset.equals(record.assetId) || !version.equals(record.versionId))
            throw Values.missing();
        int current = contexts.revision(version);
        if (input.expectedRevision() == null || input.expectedRevision() != record.contextRevision)
            throw Values.conflict("识别建议的选区版本已变化，请刷新");
        String fingerprint = Values.encode(input);
        if (record.planId != null) {
            var originalRequest = Values.object(record.requestJson);
            originalRequest.remove("appliedSelections");
            if (!Objects.equals(current, record.appliedRevision)
                    || !Values.object(fingerprint).equals(originalRequest))
                throw Values.conflict("该建议已生成方案或选区已更新，请刷新");
            var plan = assets.plan(record.planId, user);
            return new PlanRequested(
                    record.planId, record.planId, record.taskId, plan.get("status").toString());
        }
        if (current != record.contextRevision) throw Values.conflict("上下文已变化，请重新识别");
        var initial = Values.object(record.suggestionJson);
        var allowed =
                VersionContextService.list(initial.get("items")).stream()
                        .map(item -> item.get("boundaryLoopId"))
                        .collect(java.util.stream.Collectors.toSet());
        if (input.selections() == null
                || input.selections().stream().anyMatch(Objects::isNull)
                || !allowed.equals(
                        input.selections().stream()
                                .map(item -> item.get("boundaryLoopId"))
                                .collect(java.util.stream.Collectors.toSet())))
            throw Values.bad("请明确每个已识别边界的用途");
        var savedContext = Values.object(contexts.snapshot(version).get("selectionContext"));
        var selections =
                mergeSavedNotes(
                        input.selections(),
                        VersionContextService.list(savedContext.get("selections")),
                        VersionContextService.list(initial.get("items")));
        var result = RepairRecognition.classify(analysis, selections, preset);
        if ("manual_review".equals(result.get("strategy")))
            throw Values.conflict("当前选区缺少可执行的修复策略，请核对边界用途");
        var savedNote = Objects.toString(savedContext.get("protectionNote"), "");
        var note =
                savedNote.isBlank()
                        ? Objects.toString(result.get("protectionNote"), "")
                        : savedNote;
        var bundle = contexts.update(asset, version, current, selections, note, user);
        var plan =
                plans.createRecognizedPlan(
                        asset,
                        input.goal(),
                        Map.of(
                                "strategy",
                                result.get("strategy"),
                                "parameters",
                                result.get("parameters"),
                                "options",
                                result.get("options"),
                                "recognitionSnapshot",
                                Map.of(
                                        "suggestionId",
                                        record.id,
                                        "contextRevision",
                                        record.contextRevision,
                                        "items",
                                        initial.get("items"),
                                        "appliedSelections",
                                        Values.object(bundle.get("selectionContext"))
                                                .get("selections"))),
                        user);
        record.planId = plan.planId();
        record.taskId = plan.taskId();
        record.appliedRevision = ((Number) bundle.get("revision")).intValue();
        var frozen = Values.object(fingerprint);
        frozen.put(
                "appliedSelections",
                Values.object(bundle.get("selectionContext")).get("selections"));
        record.requestJson = Values.encode(frozen);
        records.updateById(record);
        access.audit(user, "REPAIR_SUGGESTION_PLANNED", id);
        return plan;
    }

    private List<Map<String, Object>> mergeSavedNotes(
            List<Map<String, Object>> selected,
            List<Map<String, Object>> saved,
            List<Map<String, Object>> items) {
        var result = new ArrayList<Map<String, Object>>();
        for (var item : selected) {
            var applied = new LinkedHashMap<>(item);
            var id = item.get("boundaryLoopId");
            var previous =
                    saved.stream()
                            .filter(s -> Objects.equals(s.get("boundaryLoopId"), id))
                            .findFirst()
                            .orElse(Map.of());
            var initial =
                    items.stream()
                            .filter(s -> Objects.equals(s.get("boundaryLoopId"), id))
                            .findFirst()
                            .orElse(Map.of());
            String oldNote = Objects.toString(previous.get("note"), "");
            String newNote = Objects.toString(item.get("note"), "");
            if (!oldNote.isBlank()
                    && (newNote.isBlank() || Objects.equals(initial.get("reason"), newNote)))
                applied.put("note", oldNote);
            if (Objects.toString(item.get("name"), "").isBlank() && previous.get("name") != null)
                applied.put("name", previous.get("name"));
            result.add(applied);
        }
        return result;
    }

    private Map<String, Object> lockCurrentAnalysis(String asset, String version, String user) {
        var binding = assets.lockAsset(asset, user);
        access.edit(binding.get("projectId").toString(), user);
        var row = assets.versionRow(version);
        if (!asset.equals(row.get("asset_id"))) throw Values.missing();
        if (!version.equals(binding.get("currentVersionId"))
                || !"READY".equals(row.get("status"))
                || row.get("analysis_json") == null) throw Values.conflict("识别建议仅适用于当前已完成分析的版本");
        return Values.object(row.get("analysis_json"));
    }

    private Map<String, Object> view(RepairSuggestion row) {
        var view = new LinkedHashMap<>(Values.object(row.suggestionJson));
        view.put("id", row.id);
        view.put("assetVersionId", row.versionId);
        view.put("contextRevision", row.contextRevision);
        view.put("planId", row.planId);
        view.put("taskId", row.taskId);
        if (row.requestJson != null) {
            var request = Values.object(row.requestJson);
            view.put(
                    "appliedSelections",
                    request.getOrDefault("appliedSelections", request.get("selections")));
        }
        return view;
    }
}
