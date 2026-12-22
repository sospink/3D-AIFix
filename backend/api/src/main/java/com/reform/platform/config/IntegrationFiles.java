package com.reform.platform.config;

import com.reform.platform.common.Values;
import java.io.IOException;
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.*;
import org.springframework.context.ApplicationContextInitializer;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.core.env.*;

/** Only these integration settings may be supplied by the administrator UI. */
public class IntegrationFiles
        implements ApplicationContextInitializer<ConfigurableApplicationContext> {
    public static final String PRESET_MODEL = "reform-preset-v1";

    public static boolean preset(Environment env) {
        return env.getProperty(
                "aifix.preset-mode",
                Boolean.class,
                env.getProperty("AIFIX_PRESET_MODE", Boolean.class, false));
    }

    public static boolean usesPresets(Environment env, String group) {
        return ("model".equals(group) || "exhibit".equals(group)) && preset(env);
    }

    public static final Map<String, List<String>> GROUPS =
            Map.of(
                    "storage",
                            List.of(
                                    "S3_ENABLED",
                                    "S3_ENDPOINT",
                                    "S3_REGION",
                                    "S3_BUCKET",
                                    "S3_ACCESS_KEY",
                                    "S3_SECRET_KEY"),
                    "exhibit",
                            List.of(
                                    "EXHIBIT_ENABLED",
                                    "EXHIBIT_TOKENHUB_KEY",
                                    "EXHIBIT_COS_REGION",
                                    "EXHIBIT_COS_BUCKET",
                                    "EXHIBIT_COS_PREFIX",
                                    "EXHIBIT_COS_ACCESS_KEY",
                                    "EXHIBIT_COS_SECRET_KEY",
                                    "EXHIBIT_CONCURRENCY"),
                    "model",
                            List.of(
                                    "HARNESS_ENABLED",
                                    "AI_PROXY_BASE_URL",
                                    "AI_PROXY_MODEL",
                                    "AI_PROXY_API_KEY"),
                    "chain",
                            List.of(
                                    "BLOCKCHAIN_ENABLED",
                                    "BLOCKCHAIN_FRONT_URL",
                                    "BLOCKCHAIN_CHAIN_ID",
                                    "BLOCKCHAIN_GROUP_ID",
                                    "BLOCKCHAIN_CONTRACT_ADDRESS",
                                    "BLOCKCHAIN_SIGNER_ADDRESS"));
    public static final Set<String> SECRETS =
            Set.of(
                    "S3_ACCESS_KEY",
                    "S3_SECRET_KEY",
                    "DEEPSEEK_API_KEY",
                    "AI_PROXY_API_KEY",
                    "EXHIBIT_TOKENHUB_KEY",
                    "EXHIBIT_COS_ACCESS_KEY",
                    "EXHIBIT_COS_SECRET_KEY");

    public static Path directory(Environment env) {
        return Path.of(
                env.getProperty(
                        "AIFIX_SETTINGS_DIR",
                        System.getProperty("user.home") + "/.reform-aifix/settings"));
    }

    public static Map<String, String> read(Path dir, String group) throws IOException {
        Path file = dir.resolve(group).resolve(group + ".json");
        var result = new LinkedHashMap<String, String>();
        if (Files.exists(file)) {
            var node = Values.JSON.readTree(Files.readString(file));
            for (String key : GROUPS.get(group))
                if (node.has(key)) result.put(key, node.get(key).asString());
        }
        return result;
    }

    public static void write(Path dir, String group, Map<String, String> values)
            throws IOException {
        dir = dir.resolve(group);
        Files.createDirectories(
                dir,
                PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rwx------")));
        Path temp =
                Files.createTempFile(
                        dir,
                        ".saving-",
                        ".tmp",
                        PosixFilePermissions.asFileAttribute(
                                PosixFilePermissions.fromString("rw-------")));
        try {
            Files.writeString(temp, Values.JSON.writeValueAsString(values));
            Files.move(
                    temp,
                    dir.resolve(group + ".json"),
                    StandardCopyOption.ATOMIC_MOVE,
                    StandardCopyOption.REPLACE_EXISTING);
        } finally {
            Files.deleteIfExists(temp);
        }
    }

    public void initialize(ConfigurableApplicationContext context) {
        var env = context.getEnvironment();
        var values = new HashMap<String, Object>();
        try {
            for (String group : GROUPS.keySet()) {
                if (usesPresets(env, group)) {
                    for (String key : GROUPS.get(group)) values.put(key, "");
                    continue;
                }
                var saved = read(directory(env), group);
                values.putAll(group.equals("model") ? CompatibleModel.settings(env, saved) : saved);
            }
            if (preset(env)) {
                values.put("HARNESS_ENABLED", "true");
                values.put("HARNESS_WEB_ENABLED", "true");
                values.put("HARNESS_VISION_ENABLED", "true");
                values.put("HARNESS_VISION_PROXY_SUPPORTED", "true");
                values.put("DEEPSEEK_API_KEY", "");
                values.put("AI_PROXY_MODEL", PRESET_MODEL);
                values.put("EXHIBIT_ENABLED", "false");
                values.put("EXHIBIT_CONCURRENCY", "1");
            }
            values.put("HARNESS_PROVIDER", "proxy");
        } catch (IOException e) {
            throw new IllegalStateException("Cannot read private integration settings", e);
        }
        env.getPropertySources()
                .addFirst(new MapPropertySource("administratorIntegrations", values));
    }
}
