package com.reform.platform.modules.task.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import java.util.Map;

public final class TaskRequests {
    private TaskRequests() {}

    public record Create(
            @NotBlank @Pattern(regexp = "SYSTEM_PROBE") String type, Map<String, Object> payload) {}
}
