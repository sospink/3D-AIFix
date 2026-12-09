package com.reform.platform.modules.user.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.List;

public final class PersonnelRequests {
    private PersonnelRequests() {}

    public record Assignment(
            @NotBlank @Size(max = 64) String projectId,
            @NotBlank @Pattern(regexp = "OWNER|EDITOR|REVIEWER|VIEWER") String role) {}

    public record Create(
            @NotBlank @Pattern(regexp = "[A-Za-z0-9_.-]{3,64}") String username,
            @NotBlank @Size(max = 120) String displayName,
            @NotBlank String password,
            @NotBlank @Pattern(regexp = "ADMIN|MEMBER") String role,
            @NotNull Boolean enabled,
            @NotNull @Size(max = 100) List<@NotNull @Valid Assignment> assignments) {}

    public record Grants(
            @Size(max = 64) String projectId,
            @NotNull @Size(max = 100) List<@NotNull @Valid Assignment> base,
            @NotNull @Size(max = 100) List<@NotNull @Valid Assignment> assignments) {}

    public record Changes(
            @NotNull @Size(min = 1, max = 100) List<@NotNull @Valid Grants> changes) {}
}
