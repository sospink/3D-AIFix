package com.reform.platform.modules.worker.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.Map;

/** Shared HTTP protocol for CPU workers and Harness runners. */
public final class WorkerProtocol {
    private WorkerProtocol() {}

    public record Hello(
            @NotBlank @Size(max = 100) String workerId,
            @NotNull @Size(max = 16) List<String> capabilities) {}

    public record Lease(@NotBlank String leaseToken) {}

    public record RepairProgress(
            @NotBlank String leaseToken,
            @NotBlank @Pattern(regexp = "[A-Z_]{1,24}") String stage,
            @NotNull @Min(0) @Max(8) Integer repairedLoops) {}

    public record Result(@NotBlank String leaseToken, @NotNull Map<String, Object> result) {}

    public record Failure(
            @NotBlank String leaseToken, @NotBlank @Size(max = 80) String errorCode) {}
}
