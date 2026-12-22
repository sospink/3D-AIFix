package com.reform.platform.modules.exhibit.dto;

import com.reform.platform.modules.exhibit.domain.ExhibitScene;
import java.time.Instant;

public final class ExhibitStageProtocol {
    private ExhibitStageProtocol() {}

    public record Submit(
            Integer revision,
            String idempotencyKey,
            String kind,
            String prompt,
            String referenceFileId,
            boolean confirmed,
            Boolean preset) {
        public Submit(
                Integer revision,
                String idempotencyKey,
                String kind,
                String prompt,
                String referenceFileId,
                boolean confirmed) {
            this(revision, idempotencyKey, kind, prompt, referenceFileId, confirmed, null);
        }
    }

    public record Revision(Integer revision) {}

    public record Quota(int used, int personalUsed, Integer limit, Instant resetsAt) {}

    public record Resolve(Integer revision, String providerId) {}

    public record View(
            String id,
            String versionId,
            int revision,
            String kind,
            String status,
            String providerId,
            String errorCode,
            Instant createdAt,
            Instant updatedAt,
            String resultFileId,
            ExhibitScene scene,
            boolean resumable,
            boolean preset) {}

    public record Claim(String id, String leaseToken, int leaseSeconds, String phase) {}

    public record Failure(String errorCode) {}
}
