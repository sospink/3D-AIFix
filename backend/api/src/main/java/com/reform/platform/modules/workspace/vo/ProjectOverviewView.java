package com.reform.platform.modules.workspace.vo;

import java.util.List;

public record ProjectOverviewView(
        String projectId,
        String role,
        String viewMode,
        int days,
        String timezone,
        String today,
        String generatedAt,
        Metrics metrics,
        List<TrendPoint> trend,
        List<Stage> stages,
        List<Asset> assets,
        List<Activity> activity) {
    public record Metrics(
            long assetTotal,
            long pendingPlanTotal,
            long pendingReviewTotal,
            long archivedAssetTotal,
            long archiveTotal,
            long evidenceConfirmedTotal,
            long processedTaskTotal) {}

    public record TrendPoint(String date, long imported, long archived) {}

    public record Stage(String key, String label, long count) {}

    public record Asset(
            String id,
            String name,
            String status,
            String stage,
            String currentVersionId,
            String adoptedVersionId,
            String candidateVersionId,
            String inputVersionId,
            String updatedAt,
            String planId,
            String planStatus) {}

    public record Activity(
            String id,
            String kind,
            String assetId,
            String assetName,
            String createdAt,
            String archiveId,
            String transactionHash) {}
}
