package com.reform.platform.modules.auth.service;

import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import org.springframework.stereotype.Component;

@Component
public class LoginAttempts {
    private final Map<String, Entry> attempts = new HashMap<>();

    private record Entry(int count, long expires) {}

    public synchronized boolean allowed(String key) {
        long now = Instant.now().getEpochSecond();
        attempts.entrySet().removeIf(entry -> entry.getValue().expires() < now);
        var entry = attempts.get(key);
        return entry == null ? attempts.size() < 10000 : entry.count() < 5;
    }

    public synchronized void failed(String key) {
        long now = Instant.now().getEpochSecond();
        var existing = attempts.get(key);
        attempts.put(
                key,
                new Entry(
                        existing == null ? 1 : existing.count() + 1,
                        existing == null ? now + 60 : existing.expires()));
    }

    public synchronized void success(String key) {
        attempts.remove(key);
    }

    public static String key(jakarta.servlet.http.HttpServletRequest request) {
        String username = request.getParameter("username");
        return request.getRemoteAddr()
                + ":"
                + (username == null ? "" : username.substring(0, Math.min(64, username.length())));
    }
}
