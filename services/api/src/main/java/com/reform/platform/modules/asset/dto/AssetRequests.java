package com.reform.platform.modules.asset.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.Map;

/** Fixed request fields, with only registered algorithm parameters left as dynamic JSON. */
public final class AssetRequests {
    private AssetRequests() {}

    public record Goal(
            @NotBlank @Size(max = 2000) String goal, String templateId, Object templateRevision) {}

    public record Rename(@NotBlank @Size(max = 160) String name) {}

    public record Approve(boolean assumptionsConfirmed, Map<String, Object> parameters) {}

    public record Decision(
            @NotBlank String candidateVersionId,
            @NotBlank String decision,
            @NotBlank @Size(max = 2000) String note) {}
}
