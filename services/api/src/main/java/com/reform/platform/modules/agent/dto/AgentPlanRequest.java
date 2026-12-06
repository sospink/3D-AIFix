package com.reform.platform.modules.agent.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** Legacy summary-planning request; mesh-bound planning remains in the asset workflow. */
public record AgentPlanRequest(
        @NotBlank @Size(max = 64) String projectId,
        @NotBlank @Size(max = 100) String assetVersionId,
        @NotBlank @Size(max = 2000) String goal,
        @NotBlank @Size(max = 4000) String analysisSummary) {}
