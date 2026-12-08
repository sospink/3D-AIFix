package com.reform.platform.modules.asset.vo;

import java.util.List;

public record AssetCatalogSummary(
        String stage,
        List<Double> dimensionsMm,
        String analysisVersionId,
        String previewVersionId,
        String previewVersionKind,
        PreviewFile previewFile,
        LatestPlan latestPlan) {
    public record PreviewFile(
            String id,
            String assetId,
            String versionId,
            String role,
            String name,
            String format,
            long byteSize,
            String sha256,
            String contentUrl) {}

    public record LatestPlan(String id, String status, String strategy) {}
}
