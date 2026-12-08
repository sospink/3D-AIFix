package com.reform.platform.modules.system.vo;

import java.util.List;

public record AdminOverviewView(
        int days,
        String timezone,
        String generatedAt,
        String firstSampleAt,
        String lastSampleAt,
        String scope,
        Metrics metrics,
        SystemStatus status,
        Model model,
        Settings settings,
        List<Point> series,
        List<Point> recentSeries,
        List<Node> nodes,
        List<Attention> attention,
        JvmMemory jvmMemory) {
    /** Current API JVM allocations; not process RSS or other execution services. */
    public record JvmMemory(
            String scope,
            long heapUsedBytes,
            long heapCommittedBytes,
            Long heapMaxBytes,
            long nonHeapUsedBytes) {}

    public record Metrics(
            long executionNodes,
            long modelRoutes,
            long enabledAccounts,
            long administrators,
            long attentionTotal) {}

    public record Model(
            boolean enabled,
            String provider,
            String name,
            boolean keyConfigured,
            boolean visionEnabled) {}

    public record Settings(
            boolean storageConfigured,
            boolean serviceAuthConfigured,
            String toolPolicy,
            long maxUploadBytes,
            long registeredStorageBytes,
            long registeredFiles) {}

    public record Point(
            String date,
            Double cpuPercent,
            Double memoryPercent,
            Long storageBytes,
            Long fileCount,
            Long apiRequests,
            Long apiErrors,
            long samples) {}

    public record Node(String id, List<String> capabilities, String lastSeen) {}

    public record Attention(
            String id,
            String severity,
            String title,
            String source,
            String occurredAt,
            String state,
            String target,
            String resourceId) {}
}
