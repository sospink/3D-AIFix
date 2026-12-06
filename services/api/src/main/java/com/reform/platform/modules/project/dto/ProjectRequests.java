package com.reform.platform.modules.project.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public final class ProjectRequests {
    private ProjectRequests() {}

    public record Create(
            @NotBlank @Size(max = 120) String name, @Size(max = 2000) String description) {}

    public record Update(
            @Size(min = 1, max = 120) String name, @Size(max = 2000) String description) {}

    public record Member(@NotBlank @Pattern(regexp = "EDITOR|REVIEWER|VIEWER") String role) {}

    // Keep Object at this boundary: the contract deliberately rejects JSON fractions and strings.
    public record Archive(@NotNull Object revision, @Size(max = 500) String reason) {}

    public record Restore(@NotNull Object revision) {}
}
