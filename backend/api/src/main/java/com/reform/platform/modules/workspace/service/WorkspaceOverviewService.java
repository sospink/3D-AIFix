package com.reform.platform.modules.workspace.service;

import com.reform.platform.common.DatabaseTimes;
import com.reform.platform.common.Values;
import com.reform.platform.modules.project.service.DownloadPolicyService;
import com.reform.platform.modules.workspace.mapper.OverviewRows;
import com.reform.platform.modules.workspace.mapper.WorkspaceOverviewMapper;
import com.reform.platform.modules.workspace.vo.ProjectOverviewView;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class WorkspaceOverviewService {
    private static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");
    private static final Map<String, String> STAGES = stageLabels();
    private final WorkspaceOverviewMapper mapper;
    private final DownloadPolicyService downloads;
    private final DatabaseTimes times;

    public WorkspaceOverviewService(
            WorkspaceOverviewMapper mapper, DownloadPolicyService downloads, DatabaseTimes times) {
        this.mapper = mapper;
        this.downloads = downloads;
        this.times = times;
    }

    @Transactional(readOnly = true, isolation = Isolation.READ_COMMITTED)
    public ProjectOverviewView get(String projectId, int days, String user) {
        if (days != 7 && days != 30) throw Values.bad("概览范围仅支持近7天或近30天");
        downloads.get(projectId, user);
        Instant generated = Instant.now();
        LocalDate today = generated.atZone(ZONE).toLocalDate();
        LocalDate first = today.minusDays(days - 1L);
        Timestamp start = Timestamp.from(first.atStartOfDay(ZONE).toInstant());
        Timestamp end = Timestamp.from(today.plusDays(1).atStartOfDay(ZONE).toInstant());
        var metrics = mapper.metrics(projectId, start, end);
        var imported = indexTrend(mapper.importTrend(projectId, start, end, times.isMysql()));
        var archived = indexTrend(mapper.archiveTrend(projectId, start, end, times.isMysql()));
        List<ProjectOverviewView.TrendPoint> trend = new ArrayList<>();
        for (int index = 0; index < days; index++) {
            String date = first.plusDays(index).toString();
            trend.add(
                    new ProjectOverviewView.TrendPoint(
                            date,
                            imported.getOrDefault(date, 0L),
                            archived.getOrDefault(date, 0L)));
        }
        var stageCounts = new LinkedHashMap<String, Long>();
        for (var row : mapper.stages(projectId)) stageCounts.put(row.key(), row.count());
        var stages =
                STAGES.entrySet().stream()
                        .map(
                                entry ->
                                        new ProjectOverviewView.Stage(
                                                entry.getKey(),
                                                entry.getValue(),
                                                stageCounts.getOrDefault(entry.getKey(), 0L)))
                        .toList();
        var assets =
                mapper.priorityAssets(projectId).stream()
                        .map(
                                row ->
                                        new ProjectOverviewView.Asset(
                                                row.id(),
                                                row.name(),
                                                row.status(),
                                                row.stage(),
                                                row.currentVersionId(),
                                                row.adoptedVersionId(),
                                                row.candidateVersionId(),
                                                row.inputVersionId(),
                                                instant(row.updatedAt()),
                                                row.planId(),
                                                row.planStatus()))
                        .toList();
        var activityRows = mapper.recentActivity(projectId, start, end, times.isMysql());
        // Recheck membership, role and current content policy after all queries:
        // revoked users must not receive a stale role or a now-restricted chain hash.
        var policy = downloads.get(projectId, user);
        String role = policy.get("currentRole").toString();
        boolean readArchive =
                Boolean.TRUE.equals(Values.object(policy.get("effective")).get("ARCHIVE"));
        var activity =
                activityRows.stream()
                        .map(
                                row ->
                                        new ProjectOverviewView.Activity(
                                                row.id(),
                                                row.kind(),
                                                row.assetId(),
                                                row.assetName(),
                                                instant(row.createdAt()),
                                                readArchive ? row.archiveId() : null,
                                                readArchive ? row.transactionHash() : null))
                        .toList();
        return new ProjectOverviewView(
                projectId,
                role,
                // The current policy resolves global ADMIN to OWNER before project membership.
                "REVIEWER".equals(role) ? "REVIEW" : "OPERATIONS",
                days,
                ZONE.getId(),
                today.toString(),
                generated.toString(),
                metrics,
                trend,
                stages,
                assets,
                activity);
    }

    private Map<String, Long> indexTrend(List<OverviewRows.Trend> rows) {
        var result = new LinkedHashMap<String, Long>();
        for (var row : rows) result.put(row.date(), row.count());
        return result;
    }

    private static String instant(Timestamp value) {
        return value == null ? null : value.toInstant().toString();
    }

    private static Map<String, String> stageLabels() {
        var stages = new LinkedHashMap<String, String>();
        stages.put("ANALYSIS", "网格分析");
        stages.put("PLANNING", "方案生成");
        stages.put("CONFIRMATION", "方案待确认");
        stages.put("EXECUTING", "修复执行");
        stages.put("REVIEW", "候选待评审");
        stages.put("ARCHIVED", "已归档");
        stages.put("READY", "待处理");
        stages.put("FAILED", "处理失败");
        return java.util.Collections.unmodifiableMap(stages);
    }
}
