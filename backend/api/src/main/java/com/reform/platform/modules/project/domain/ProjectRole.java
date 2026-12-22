package com.reform.platform.modules.project.domain;

import java.util.Set;

public enum ProjectRole {
    OWNER,
    EDITOR,
    REVIEWER,
    VIEWER;

    public static Set<String> editors() {
        return Set.of(OWNER.name(), EDITOR.name());
    }

    public static Set<String> reviewers() {
        return Set.of(OWNER.name(), REVIEWER.name());
    }
}
