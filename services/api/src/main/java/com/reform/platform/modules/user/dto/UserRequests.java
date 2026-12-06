package com.reform.platform.modules.user.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public final class UserRequests {
    private UserRequests() {}

    public record Create(
            @NotBlank @Pattern(regexp = "[A-Za-z0-9_.-]{3,64}") String username,
            @NotBlank @Size(max = 120) String displayName,
            @NotBlank String password,
            @NotBlank @Pattern(regexp = "ADMIN|MEMBER") String role) {}

    public record Update(
            @Size(min = 1, max = 120) String displayName,
            @Pattern(regexp = "ADMIN|MEMBER") String role,
            Boolean enabled) {}

    public record ResetPassword(@NotBlank String password) {}

    public record ChangePassword(@NotBlank String currentPassword, @NotBlank String newPassword) {}
}
