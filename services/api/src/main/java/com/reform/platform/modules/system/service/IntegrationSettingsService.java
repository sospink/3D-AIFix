package com.reform.platform.modules.system.service;

import com.reform.platform.common.Values;
import com.reform.platform.config.CompatibleModel;
import com.reform.platform.config.IntegrationFiles;
import com.reform.platform.modules.auth.service.Access;
import java.io.IOException;
import java.net.URI;
import java.util.*;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Service;

@Service
public class IntegrationSettingsService {
    private final Access access;
    private final Environment env;
    private static final Set<String> RETIRED_EXHIBIT_FIELDS =
            Set.of("EXHIBIT_DAILY_LIMIT", "EXHIBIT_PROJECTS", "EXHIBIT_PILOT_PROJECTS");
    private static final Map<String, String> DEFAULTS =
            Map.of(
                    "EXHIBIT_CONCURRENCY",
                    "1",
                    "EXHIBIT_COS_REGION",
                    "ap-nanjing",
                    "EXHIBIT_COS_PREFIX",
                    "3d/showcase/",
                    "S3_REGION",
                    "us-east-1",
                    "BLOCKCHAIN_GROUP_ID",
                    "1",
                    "BLOCKCHAIN_CHAIN_ID",
                    "1");

    public IntegrationSettingsService(Access access, Environment env) {
        this.access = access;
        this.env = env;
    }

    public record Settings(
            Map<String, String> fields,
            Set<String> configuredSecrets,
            boolean pending,
            String revision) {}

    public record Change(String revision, Map<String, String> fields) {}

    private Map<String, String> effective(String group) {
        if (group.equals("model")) return CompatibleModel.settings(env, Map.of());
        var values = new LinkedHashMap<String, String>();
        for (String key : keys(group))
            values.put(
                    key,
                    env.getProperty(
                            key,
                            DEFAULTS.getOrDefault(key, key.endsWith("_ENABLED") ? "false" : "")));
        return values;
    }

    private List<String> keys(String group) {
        var keys = IntegrationFiles.GROUPS.get(group);
        if (keys == null) throw Values.bad("未知服务");
        return keys;
    }

    public synchronized Settings get(String user, String group) throws IOException {
        access.requireAdmin(user);
        if (IntegrationFiles.usesPresets(env, group)) {
            var fields = new LinkedHashMap<String, String>();
            for (var key : keys(group)) {
                if (!IntegrationFiles.SECRETS.contains(key))
                    fields.put(key, env.getProperty(key, ""));
            }
            return new Settings(fields, Set.of(), false, "preset");
        }
        var runtime = effective(group);
        var saved = IntegrationFiles.read(IntegrationFiles.directory(env), group);
        var fields = new LinkedHashMap<>(runtime);
        fields.putAll(group.equals("model") ? CompatibleModel.settings(env, saved) : saved);
        boolean pending = !fields.equals(runtime);
        var secrets = new HashSet<String>();
        for (String key : IntegrationFiles.SECRETS) {
            String value = fields.remove(key);
            if (value != null && !value.isBlank()) secrets.add(key);
        }
        var path = IntegrationFiles.directory(env).resolve(group).resolve(group + ".json");
        String revision =
                java.nio.file.Files.exists(path)
                        ? java.nio.file.Files.getLastModifiedTime(path).toString()
                        : "initial";
        return new Settings(fields, secrets, pending, revision);
    }

    public synchronized Settings save(String user, String group, Change request)
            throws IOException {
        var previous = get(user, group);
        if (IntegrationFiles.usesPresets(env, group)) {
            throw Values.conflict("预置演示期间不接收云端模型和展示服务配置");
        }
        if (request == null
                || request.fields() == null
                || request.fields().keySet().stream()
                        .anyMatch(
                                key ->
                                        !keys(group).contains(key)
                                                && !("exhibit".equals(group)
                                                        && RETIRED_EXHIBIT_FIELDS.contains(key))))
            throw Values.bad("服务配置字段无效");
        if (!previous.revision().equals(request.revision())) throw Values.conflict("配置已更新，请重新打开");
        var values = effective(group);
        var saved = IntegrationFiles.read(IntegrationFiles.directory(env), group);
        values.putAll(group.equals("model") ? CompatibleModel.settings(env, saved) : saved);
        for (var entry : request.fields().entrySet()) {
            if (group.equals("exhibit") && RETIRED_EXHIBIT_FIELDS.contains(entry.getKey()))
                continue;
            var v = entry.getValue();
            if (v == null
                    || v.length() > 4096
                    || v.chars().anyMatch(Character::isISOControl)
                    || v.contains("${")) throw Values.bad("配置值格式无效");
            if (!IntegrationFiles.SECRETS.contains(entry.getKey()) || !v.isBlank())
                values.put(entry.getKey(), v.trim());
        }
        for (String key : values.keySet()) {
            String v = values.get(key);
            if ((key.equals("BLOCKCHAIN_CHAIN_ID") || key.equals("BLOCKCHAIN_GROUP_ID"))
                    && !v.matches("[1-9][0-9]{0,8}")) throw Values.bad("链和群组编号须为有效正整数");

            if (key.endsWith("_ENABLED") && !Set.of("true", "false").contains(v))
                throw Values.bad("启用状态无效");
            if (key.endsWith("_URL") || key.equals("S3_ENDPOINT")) {
                try {
                    var uri = URI.create(v);
                    if (!v.isEmpty()
                            && (!Set.of("https", "http").contains(uri.getScheme())
                                    || uri.getHost() == null
                                    || uri.getUserInfo() != null
                                    || uri.getQuery() != null
                                    || uri.getFragment() != null))
                        throw new IllegalArgumentException();
                } catch (IllegalArgumentException ex) {
                    throw Values.bad("请输入有效服务地址");
                }
                if (!v.equals(previous.fields().get(key))) {
                    String secret =
                            key.equals("S3_ENDPOINT")
                                    ? "S3_SECRET_KEY"
                                    : key.equals("AI_PROXY_BASE_URL") ? "AI_PROXY_API_KEY" : "";
                    if (previous.configuredSecrets().contains(secret)
                            && request.fields().getOrDefault(secret, "").isBlank())
                        throw Values.bad("更改服务地址时请重新输入对应密钥");
                }
            }
        }
        if (Boolean.parseBoolean(values.get(keys(group).getFirst()))) {
            var required = keys(group);
            if (group.equals("exhibit")) {
                validateExhibit(values);
                required = List.of("EXHIBIT_CONCURRENCY");
            }
            if (group.equals("model")) {
                String token = env.getProperty("app.harness-token", "");
                if (token.length() < 32 || token.equals(env.getProperty("app.worker-token")))
                    throw Values.bad("请先在部署时初始化独立的 Harness 内部令牌");
            }
            for (String k : required) if (values.get(k).isBlank()) throw Values.bad("请补全启用该服务所需字段");
            if (group.equals("chain")) {
                for (String k : List.of("BLOCKCHAIN_CHAIN_ID", "BLOCKCHAIN_GROUP_ID"))
                    try {
                        if (Integer.parseInt(values.get(k)) < 1) throw new NumberFormatException();
                    } catch (NumberFormatException e) {
                        throw Values.bad("链和群组编号须为正整数");
                    }
                for (String k : List.of("BLOCKCHAIN_CONTRACT_ADDRESS", "BLOCKCHAIN_SIGNER_ADDRESS"))
                    if (!values.get(k).matches("0x[0-9a-fA-F]{40}")
                            || values.get(k).equals("0x" + "0".repeat(40)))
                        throw Values.bad("请输入有效的合约和签名账户地址");
            }
        }
        IntegrationFiles.write(IntegrationFiles.directory(env), group, values);
        access.audit(user, "INTEGRATION_SETTINGS_SAVED", group);
        return get(user, group);
    }

    private static void validateExhibit(Map<String, String> values) {
        if (!values.get("EXHIBIT_COS_PREFIX").matches("([a-zA-Z0-9_-]+/)+")
                || !values.get("EXHIBIT_COS_REGION").matches("[a-z]{2}-[a-z0-9-]{1,35}")
                || (!values.get("EXHIBIT_COS_BUCKET").isBlank()
                        && !values.get("EXHIBIT_COS_BUCKET").matches("[a-z0-9-]+-[0-9]{5,20}")))
            throw Values.bad("请核对 COS 地域、桶名及以 / 结尾的专用对象前缀");
        if (!values.get("EXHIBIT_CONCURRENCY").matches("[1-8]")) throw Values.bad("并发范围为 1–8");
    }
}
