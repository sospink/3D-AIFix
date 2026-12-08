package com.reform.platform.modules.repair.dto;

import jakarta.validation.constraints.*;
import java.util.List;
import java.util.Map;

public record SuggestionPlanRequest(
        @NotNull @Min(0) Integer expectedRevision,
        @NotBlank @Size(max = 2000) String goal,
        @NotNull @Size(max = 20) List<Map<String, Object>> selections) {}
