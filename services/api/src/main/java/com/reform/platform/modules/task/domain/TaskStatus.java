package com.reform.platform.modules.task.domain;

import java.util.Arrays;
import java.util.Set;
import java.util.stream.Collectors;

/** Exact database/API state names; transition guards remain explicit in the owning service. */
public enum TaskStatus {
    QUEUED,
    RUNNING,
    COMPLETED,
    FAILED,
    CANCELLED,
    CANCEL_REQUESTED;

    private static final Set<String> NAMES =
            Arrays.stream(values()).map(Enum::name).collect(Collectors.toUnmodifiableSet());

    public static boolean supports(String value) {
        return NAMES.contains(value);
    }
}
