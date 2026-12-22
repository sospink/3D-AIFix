package com.reform.platform.modules.task.domain;

import java.util.Set;

/** Persisted task names are also executor capability names; never rename wire values. */
public enum TaskType {
    SYSTEM_PROBE,
    ANALYZE_MODEL,
    REPAIR_MODEL,
    AGENT_PLAN,
    REFERENCE_VISION;

    public static Set<String> workerTypes() {
        return Set.of(SYSTEM_PROBE.name(), ANALYZE_MODEL.name(), REPAIR_MODEL.name());
    }

    public static Set<String> geometryTypes() {
        return Set.of(ANALYZE_MODEL.name(), REPAIR_MODEL.name());
    }
}
