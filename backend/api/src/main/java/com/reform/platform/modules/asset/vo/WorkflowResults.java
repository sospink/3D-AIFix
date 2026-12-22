package com.reform.platform.modules.asset.vo;

import java.util.LinkedHashMap;
import java.util.Map;

/** Typed command results. Legacy projections are restricted to the existing workflow facade. */
public final class WorkflowResults {
    private WorkflowResults() {}

    public record TaskReference(String id, String status) {
        public Map<String, Object> toLegacyMap() {
            return Map.of("id", id, "status", status);
        }
    }

    public record VersionUploaded(String id, String taskId, String status) {
        public Map<String, Object> toLegacyMap() {
            return Map.of("id", id, "taskId", taskId, "status", status);
        }
    }

    public record PlanRequested(String id, String planId, String taskId, String status) {
        public Map<String, Object> toLegacyMap() {
            Map<String, Object> result = new LinkedHashMap<>();
            result.put("id", id);
            result.put("planId", planId);
            result.put("taskId", taskId);
            result.put("status", status);
            return result;
        }
    }

    public record ArtifactUploaded(String fileId) {
        public Map<String, Object> toLegacyMap() {
            return Map.of("fileId", fileId);
        }
    }

    public record ReviewRecorded(String id, String decision, String archiveId) {
        public Map<String, Object> toLegacyMap() {
            return Map.of("id", id, "decision", decision, "archiveId", archiveId);
        }
    }
}
