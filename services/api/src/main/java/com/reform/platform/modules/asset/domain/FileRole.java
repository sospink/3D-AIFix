package com.reform.platform.modules.asset.domain;

import java.util.Set;

/** HTTP/file metadata roles intentionally remain lower case. */
public enum FileRole {
    SOURCE("source"),
    CANONICAL("canonical"),
    PREVIEW("preview"),
    CANDIDATE("candidate"),
    PATCH("patch"),
    REPORT("report");

    private final String wireValue;

    FileRole(String wireValue) {
        this.wireValue = wireValue;
    }

    public String wireValue() {
        return wireValue;
    }

    public static Set<String> analysisArtifacts() {
        return Set.of(CANONICAL.wireValue, PREVIEW.wireValue, REPORT.wireValue);
    }

    public static Set<String> repairArtifacts(Object strategy) {
        if (TopologyCleanup.STRATEGY.equals(strategy))
            return Set.of(CANDIDATE.wireValue, PREVIEW.wireValue, REPORT.wireValue);
        return Set.of(CANDIDATE.wireValue, PATCH.wireValue, PREVIEW.wireValue, REPORT.wireValue);
    }

    public static Set<String> workerArtifacts() {
        return Set.of(
                CANONICAL.wireValue,
                PREVIEW.wireValue,
                CANDIDATE.wireValue,
                PATCH.wireValue,
                REPORT.wireValue);
    }
}
