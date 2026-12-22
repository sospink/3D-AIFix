package com.reform.platform.modules.project.vo;

import java.util.LinkedHashMap;
import java.util.Map;

public record DownloadPolicyView(
        String projectId,
        int revision,
        Map<String, Map<String, Boolean>> rules,
        String currentRole,
        Map<String, Boolean> effective,
        boolean canManage,
        String updatedBy,
        String updatedAt) {

    public static DownloadPolicyView from(Map<String, Object> value) {
        var rules = new LinkedHashMap<String, Map<String, Boolean>>();
        ((Map<?, ?>) value.get("rules"))
                .forEach((role, categories) -> rules.put(role.toString(), booleans(categories)));
        return new DownloadPolicyView(
                value.get("projectId").toString(),
                ((Number) value.get("revision")).intValue(),
                rules,
                value.get("currentRole").toString(),
                booleans(value.get("effective")),
                (Boolean) value.get("canManage"),
                text(value, "updatedBy"),
                text(value, "updatedAt"));
    }

    private static Map<String, Boolean> booleans(Object value) {
        var checked = new LinkedHashMap<String, Boolean>();
        ((Map<?, ?>) value)
                .forEach((key, allowed) -> checked.put(key.toString(), (Boolean) allowed));
        return checked;
    }

    private static String text(Map<String, Object> value, String field) {
        return value.get(field) == null ? null : value.get(field).toString();
    }
}
