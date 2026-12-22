package com.reform.platform.modules.template.vo;

import java.util.Map;

/** Public current-template view; name keys and raw JSON columns are internal. */
public record RepairTemplateView(
        String id,
        String projectId,
        String name,
        String description,
        String goal,
        boolean enabled,
        int revision,
        boolean deleted,
        String createdBy,
        String updatedBy,
        String constraints,
        String createdAt,
        String updatedAt) {

    public static RepairTemplateView from(Map<String, Object> value) {
        return new RepairTemplateView(
                text(value, "id"),
                text(value, "projectId"),
                text(value, "name"),
                text(value, "description"),
                text(value, "goal"),
                (Boolean) value.get("enabled"),
                ((Number) value.get("revision")).intValue(),
                (Boolean) value.get("deleted"),
                text(value, "createdBy"),
                text(value, "updatedBy"),
                text(value, "constraints"),
                text(value, "createdAt"),
                text(value, "updatedAt"));
    }

    private static String text(Map<String, Object> value, String field) {
        return value.get(field) == null ? null : value.get(field).toString();
    }
}
