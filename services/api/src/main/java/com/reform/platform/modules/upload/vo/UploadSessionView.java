package com.reform.platform.modules.upload.vo;

import java.util.List;
import java.util.Map;

/** Stable HTTP projection. Database-only staging paths never leave the service. */
public record UploadSessionView(
        String id,
        String projectId,
        String name,
        String filename,
        long sizeBytes,
        String sha256,
        String units,
        String upAxis,
        String sourceType,
        String status,
        int chunkSizeBytes,
        int chunkCount,
        List<ChunkProgress> uploadedChunks,
        long uploadedBytes,
        String assetId,
        String taskId,
        String createdAt,
        String updatedAt,
        String expiresAt) {

    public record ChunkProgress(int index, int sizeBytes, String sha256) {}

    public static UploadSessionView from(Map<String, Object> value) {
        var chunks =
                ((List<?>) value.get("uploadedChunks"))
                        .stream()
                                .map(
                                        raw -> {
                                            var chunk = (Map<?, ?>) raw;
                                            return new ChunkProgress(
                                                    ((Number) chunk.get("index")).intValue(),
                                                    ((Number) chunk.get("sizeBytes")).intValue(),
                                                    chunk.get("sha256").toString());
                                        })
                                .toList();
        return new UploadSessionView(
                text(value, "id"),
                text(value, "projectId"),
                text(value, "name"),
                text(value, "filename"),
                ((Number) value.get("sizeBytes")).longValue(),
                text(value, "sha256"),
                text(value, "units"),
                text(value, "upAxis"),
                text(value, "sourceType"),
                text(value, "status"),
                ((Number) value.get("chunkSizeBytes")).intValue(),
                ((Number) value.get("chunkCount")).intValue(),
                chunks,
                ((Number) value.get("uploadedBytes")).longValue(),
                text(value, "assetId"),
                text(value, "taskId"),
                text(value, "createdAt"),
                text(value, "updatedAt"),
                text(value, "expiresAt"));
    }

    private static String text(Map<String, Object> value, String field) {
        return value.get(field) == null ? null : value.get(field).toString();
    }
}
