package com.reform.platform.config;

import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.core.env.Environment;

/** Resolve model credentials together with the endpoint that owns them. */
public final class CompatibleModel {
    public static final String ENDPOINT = "https://tokenhub.tencentmaas.com/v1";
    public static final String MODEL = "deepseek/deepseek-flash";

    private CompatibleModel() {}

    public static Map<String, String> settings(Environment env, Map<String, String> saved) {
        String envEndpoint = env.getProperty("AI_PROXY_BASE_URL", "").strip();
        String savedEndpoint = saved.getOrDefault("AI_PROXY_BASE_URL", "").strip();
        String endpoint =
                !savedEndpoint.isEmpty()
                        ? savedEndpoint
                        : envEndpoint.isEmpty() ? ENDPOINT : envEndpoint;
        String model =
                saved.getOrDefault("AI_PROXY_MODEL", env.getProperty("AI_PROXY_MODEL", "")).strip();
        String key = "";
        if (!savedEndpoint.isEmpty() && saved.containsKey("AI_PROXY_API_KEY")) {
            key = saved.get("AI_PROXY_API_KEY");
        } else if (!envEndpoint.isEmpty() && envEndpoint.equals(endpoint)) {
            key = env.getProperty("AI_PROXY_API_KEY", "");
        }
        var resolved = new LinkedHashMap<String, String>();
        resolved.put(
                "HARNESS_ENABLED",
                saved.getOrDefault("HARNESS_ENABLED", env.getProperty("HARNESS_ENABLED", "false")));
        resolved.put("AI_PROXY_BASE_URL", endpoint);
        resolved.put("AI_PROXY_MODEL", model.isEmpty() ? MODEL : model);
        resolved.put("AI_PROXY_API_KEY", key);
        return resolved;
    }
}
