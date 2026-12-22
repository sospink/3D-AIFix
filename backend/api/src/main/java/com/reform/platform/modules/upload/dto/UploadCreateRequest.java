package com.reform.platform.modules.upload.dto;

import com.reform.platform.common.Values;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** Validated import metadata. Parsing preserves strict JSON types and legacy error messages. */
public record UploadCreateRequest(
        String projectId,
        String name,
        String filename,
        String format,
        long sizeBytes,
        String sha256,
        String units,
        String upAxis,
        String sourceType,
        String idempotencyKey) {
    private static final Set<String> FIELDS =
            Set.of(
                    "projectId",
                    "name",
                    "filename",
                    "sizeBytes",
                    "sha256",
                    "units",
                    "upAxis",
                    "idempotencyKey");

    public static UploadCreateRequest parse(Map<String, Object> input, long maxBytes) {
        if (!input.keySet().containsAll(FIELDS)
                || input.keySet().stream()
                        .anyMatch(key -> !FIELDS.contains(key) && !key.equals("sourceType")))
            throw Values.bad("上传会话字段不完整或存在未知字段");
        String project = text(input, "projectId", 36).trim();
        String name = text(input, "name", 160).trim();
        String filename = text(input, "filename", 240);
        String units = text(input, "units", 8).trim();
        String upAxis = text(input, "upAxis", 8).trim();
        String key = text(input, "idempotencyKey", 128).trim();
        String sourceType =
                input.containsKey("sourceType") ? text(input, "sourceType", 24) : "LOCAL_IMPORT";
        if (!Set.of("LOCAL_IMPORT", "SCAN").contains(sourceType)) throw Values.bad("模型来源不支持");
        if (!key.matches("[A-Za-z0-9_-]{16,128}")) throw Values.bad("幂等键需为16至128位字母、数字、连字符或下划线");
        if (filename.contains("/")
                || filename.contains("\\")
                || filename.chars().anyMatch(c -> c < 32 || c == 127))
            throw Values.bad("文件名必须为不含路径的安全文件名");
        int dot = filename.lastIndexOf('.');
        String format = dot < 0 ? "" : filename.substring(dot + 1).toLowerCase(Locale.ROOT);
        if (!Set.of("obj", "stl", "glb", "ply", "zip").contains(format))
            throw Values.bad("仅支持OBJ、STL、GLB、带面的PLY网格或OBJ材质ZIP包");
        if (!Set.of("mm", "cm", "m").contains(units) || !Set.of("Y", "Z").contains(upAxis))
            throw Values.bad("模型单位或向上轴不支持");
        Object size = input.get("sizeBytes");
        if (!(size instanceof Byte
                || size instanceof Short
                || size instanceof Integer
                || size instanceof Long)) throw Values.bad("sizeBytes必须为整数");
        long bytes = ((Number) size).longValue();
        if (bytes < 1) throw Values.bad("文件不能为空");
        maxBytes =
                Math.min(
                        maxBytes,
                        com.reform.platform.modules.asset.domain.ModelLimits.sourceLimit(format));
        if (bytes > maxBytes)
            throw new ResponseStatusException(
                    HttpStatus.PAYLOAD_TOO_LARGE, "文件不能超过" + (maxBytes / 1024 / 1024) + "MiB");
        if (!(input.get("sha256") instanceof String hash) || !hash.matches("[a-fA-F0-9]{64}"))
            throw Values.bad("SHA-256必须为64位十六进制");
        return new UploadCreateRequest(
                project,
                name,
                filename,
                format,
                bytes,
                hash.toLowerCase(Locale.ROOT),
                units,
                upAxis,
                sourceType,
                key);
    }

    private static String text(Map<String, Object> input, String field, int maximum) {
        if (!(input.get(field) instanceof String value)
                || value.isBlank()
                || value.length() > maximum) throw Values.bad(field + "不能为空且长度超限");
        return value;
    }
}
