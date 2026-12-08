package com.reform.platform.modules.system.service;

import com.reform.platform.common.Values;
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
    private static final Map<String, String> DEFAULTS =
            Map.of(
                    "S3_REGION",
                    "us-east-1",
                    "HARNESS_PROVIDER",
                    "deepseek",
                    "BLOCKCHAIN_GROUP_ID",
                    "1",
                    "BLOCKCHAIN_CHAIN_ID",
                    "1",
                    "DEEPSEEK_BASE_URL",
                    "https://api.deepseek.com/anthropic");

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
        var runtime = effective(group);
        var saved = IntegrationFiles.read(IntegrationFiles.directory(env), group);
        var fields = new LinkedHashMap<>(runtime);
        fields.putAll(saved);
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
        if (request == null
                || request.fields() == null
                || !keys(group).containsAll(request.fields().keySet()))
            throw Values.bad("服务配置字段无效");
        if (!previous.revision().equals(request.revision())) throw Values.conflict("配置已更新，请重新打开");
        var values = effective(group);
        values.putAll(IntegrationFiles.read(IntegrationFiles.directory(env), group));
        for (var entry : request.fields().entrySet()) {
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
                                    : key.equals("AI_PROXY_BASE_URL")
                                            ? "AI_PROXY_API_KEY"
                                            : key.equals("DEEPSEEK_BASE_URL")
                                                    ? "DEEPSEEK_API_KEY"
                                                    : "";
                    if (previous.configuredSecrets().contains(secret)
                            && request.fields().getOrDefault(secret, "").isBlank())
                        throw Values.bad("更改服务地址时请重新输入对应密钥");
                }
            }
        }
        if (Boolean.parseBoolean(values.get(keys(group).getFirst()))) {
            var required = keys(group);
            if (group.equals("model")) {
                var route = values.get("HARNESS_PROVIDER");
                if (!Set.of("proxy", "deepseek").contains(route)) throw Values.bad("请选择模型提供方");
                required =
                        required.stream()
                                .filter(
                                        k ->
                                                !k.startsWith(
                                                        route.equals("proxy")
                                                                ? "DEEPSEEK_"
                                                                : "AI_PROXY_"))
                                .toList();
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
}
