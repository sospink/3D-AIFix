package com.reform.platform.modules.workspace.mapper;

import java.sql.Timestamp;

/** Explicit database projections, kept separate from public timezone/permission projections. */
public final class OverviewRows {
    private OverviewRows() {}

    public record Asset(
            String id,
            String name,
            String status,
            String stage,
            String currentVersionId,
            String adoptedVersionId,
            String candidateVersionId,
            String inputVersionId,
            Timestamp updatedAt,
            String planId,
            String planStatus) {}

    public record Activity(
            String id,
            String kind,
            String assetId,
            String assetName,
            Timestamp createdAt,
            String archiveId,
            String transactionHash) {}

    public record Trend(String date, long count) {}

    public record Stage(String key, long count) {}
}
