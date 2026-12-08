package com.reform.platform.modules.asset.service;

import com.reform.platform.common.Values;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Set;
import org.springframework.web.multipart.MultipartFile;

public final class ModelFiles {
    private ModelFiles() {}

    public record FileData(String name, String format, byte[] bytes, String sha256) {}

    public static FileData read(MultipartFile file, Set<String> allowed) {
        if (file.isEmpty()) throw Values.bad("文件不能为空");
        if (file.getSize() > 100L * 1024 * 1024)
            throw new org.springframework.web.server.ResponseStatusException(
                    org.springframework.http.HttpStatus.PAYLOAD_TOO_LARGE, "文件不能超过100MiB");
        String raw = file.getOriginalFilename() == null ? "model" : file.getOriginalFilename();
        String name = raw.replace('\\', '/');
        name = name.substring(name.lastIndexOf('/') + 1);
        if (name.length() > 240
                || name.isBlank()
                || name.contains("\r")
                || name.contains("\n")
                || name.contains("\u0000")) throw Values.bad("文件名不合法");
        int dot = name.lastIndexOf('.');
        String format = dot < 0 ? "" : name.substring(dot + 1).toLowerCase(Locale.ROOT);
        if (!allowed.contains(format)) throw Values.bad("不支持的文件格式");
        try {
            byte[] bytes = file.getBytes();
            validate(format, bytes);
            return new FileData(
                    name,
                    format,
                    bytes,
                    HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)));
        } catch (java.io.IOException | java.security.NoSuchAlgorithmException error) {
            throw Values.bad("无法读取文件");
        }
    }

    public static void validate(String format, byte[] bytes) {
        if (format.equals("glb")) {
            if (bytes.length < 20) throw Values.bad("GLB头不完整");
            ByteBuffer buffer = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
            if (buffer.getInt() != 0x46546C67
                    || buffer.getInt() != 2
                    || Integer.toUnsignedLong(buffer.getInt()) != bytes.length)
                throw Values.bad("无效GLB文件");
            int jsonLength = buffer.getInt(), chunkType = buffer.getInt();
            if (jsonLength < 2 || 20L + jsonLength > bytes.length || chunkType != 0x4E4F534A)
                throw Values.bad("GLB缺少有效JSON段");
            try {
                String json =
                        new String(bytes, 20, jsonLength, StandardCharsets.UTF_8).stripTrailing();
                var root = Values.JSON.readTree(json);
                for (String group : Set.of("buffers", "images")) {
                    var nodes = root.get(group);
                    if (nodes != null)
                        for (var node : nodes) {
                            var uri = node.get("uri");
                            if (uri != null && !uri.asText().startsWith("data:"))
                                throw Values.bad("GLB不允许外部资源引用");
                        }
                }
            } catch (org.springframework.web.server.ResponseStatusException error) {
                throw error;
            } catch (Exception error) {
                throw Values.bad("GLB JSON段不合法");
            }
        } else if (format.equals("obj")) {
            String text = new String(bytes, StandardCharsets.UTF_8);
            if (text.indexOf('\u0000') >= 0
                    || !java.util.regex.Pattern.compile("(?m)^v\\s+[-+0-9.]").matcher(text).find()
                    || !java.util.regex.Pattern.compile("(?m)^f\\s+[-+]?\\d").matcher(text).find())
                throw Values.bad("OBJ必须包含顶点和面");
        } else if (format.equals("stl")) {
            boolean binary = false;
            if (bytes.length >= 84) {
                long count =
                        Integer.toUnsignedLong(
                                ByteBuffer.wrap(bytes, 80, 4)
                                        .order(ByteOrder.LITTLE_ENDIAN)
                                        .getInt());
                binary = 84L + 50L * count == bytes.length && count > 0;
            }
            if (!binary) {
                String text = new String(bytes, StandardCharsets.US_ASCII);
                if (!text.stripLeading().startsWith("solid")
                        || !text.contains("facet")
                        || !text.contains("endsolid")) throw Values.bad("无效STL文件");
            }
        } else if (format.equals("ply")) {
            // This bounded admission check is not a geometry parser. Worker validates every
            // count/property/index.
            String prefix =
                    new String(
                            bytes, 0, Math.min(bytes.length, 64 * 1024), StandardCharsets.US_ASCII);
            var end = java.util.regex.Pattern.compile("(?m)^end_header\\r?$").matcher(prefix);
            if (!prefix.startsWith("ply\n") && !prefix.startsWith("ply\r\n"))
                throw Values.bad("无效PLY文件头");
            if (!end.find()) throw Values.bad("PLY文件头缺失或超过64KiB");
            String header = prefix.substring(0, end.end());
            if (!java.util.regex.Pattern.compile(
                            "(?m)^format (ascii|binary_little_endian|binary_big_endian) 1\\.0\\r?$")
                    .matcher(header)
                    .find()) throw Values.bad("只支持PLY 1.0网格");
            if (!java.util.regex.Pattern.compile("(?m)^element vertex [1-9][0-9]*\\r?$")
                            .matcher(header)
                            .find()
                    || !java.util.regex.Pattern.compile("(?m)^element face [1-9][0-9]*\\r?$")
                            .matcher(header)
                            .find()) throw Values.bad("PLY必须包含顶点和面；纯点云尚不支持修复");
        } else if (format.equals("zip")) {
            ModelBundleAdmission.validate(bytes);
        } else if (format.equals("json")) {
            try {
                Values.JSON.readTree(bytes);
            } catch (Exception error) {
                throw Values.bad("报告必须为有效JSON");
            }
        }
    }
}
