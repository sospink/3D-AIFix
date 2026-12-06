package com.reform.platform.modules.auth.vo;

public record SessionView(boolean authenticated, String username, String displayName, String role) {
    public static SessionView guest() {
        return new SessionView(false, "", "", "");
    }
}
