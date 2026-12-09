package com.reform.platform.modules.user.vo;

import java.util.List;

public record PersonnelView(
        String username,
        String displayName,
        String role,
        boolean enabled,
        List<Assignment> assignments,
        long assignmentCount) {
    public record Assignment(String projectId, String projectName, String role) {}

    public record Page(List<PersonnelView> items, long total, int page, int size) {}
}
