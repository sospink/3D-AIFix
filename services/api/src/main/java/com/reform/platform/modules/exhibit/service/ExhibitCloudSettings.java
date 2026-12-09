package com.reform.platform.modules.exhibit.service;

import org.springframework.core.env.Environment;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

@Component
public class ExhibitCloudSettings {
    final Environment env;

    public ExhibitCloudSettings(Environment env) {
        this.env = env;
    }

    String val(String key) {
        return env.getProperty(key, "").strip();
    }

    String require(String key) {
        var v = val(key);
        if (v.isEmpty())
            throw new ConfigurationConflict(
                    "GENERATION_CONFIGURATION_MISSING", "生成服务缺少配置 " + key + "，请联系管理员补全后重试");
        return v;
    }

    boolean enabled() {
        return Boolean.parseBoolean(val("EXHIBIT_ENABLED"));
    }

    static final class ConfigurationConflict extends ResponseStatusException {
        final String code;

        ConfigurationConflict(String code, String message) {
            super(HttpStatus.CONFLICT, message);
            this.code = code;
        }
    }

    int concurrency() {
        return Math.clamp(env.getProperty("EXHIBIT_CONCURRENCY", Integer.class, 1), 1, 8);
    }

    void available(String kind) {
        if (!enabled())
            throw new ConfigurationConflict("GENERATION_SERVICE_DISABLED", "展示生成服务已关闭，请联系管理员开启后重试");
        if (kind.equals("SCENE")) {
            require("AI_PROXY_BASE_URL");
            require("AI_PROXY_API_KEY");
            require("AI_PROXY_MODEL");
            return;
        }
        require("EXHIBIT_TOKENHUB_KEY");
        if (kind.equals("TEXTURE")) {
            for (String key :
                    new String[] {
                        "EXHIBIT_COS_REGION",
                        "EXHIBIT_COS_BUCKET",
                        "EXHIBIT_COS_PREFIX",
                        "EXHIBIT_COS_ACCESS_KEY",
                        "EXHIBIT_COS_SECRET_KEY"
                    }) require(key);
        }
    }
}
