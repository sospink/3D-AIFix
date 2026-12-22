package com.reform.platform.modules.asset.service;

import com.reform.platform.common.Values;
import com.reform.platform.modules.asset.domain.ModelLimits;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Set;
import org.springframework.web.multipart.MultipartFile;

public final class ModelFiles {
    private ModelFiles() {}

    public record FileData(
            String name,
            String format,
            org.springframework.core.io.InputStreamSource source,
            long size,
            String sha256) {}

    public static FileData read(MultipartFile file, Set<String> allowed) {
        return read(file, allowed, 0);
    }

    public static FileData read(MultipartFile file, Set<String> allowed, long artifactLimit) {
        if (file.isEmpty()) throw Values.bad("文件不能为空");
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
        long limit = artifactLimit == 0 ? ModelLimits.sourceLimit(format) : artifactLimit;
        if (file.getSize() > limit)
            throw new org.springframework.web.server.ResponseStatusException(
                    org.springframework.http.HttpStatus.PAYLOAD_TOO_LARGE,
                    "文件不能超过" + (limit >> 20) + "MiB");
        try (var input = file.getInputStream();
                var content = file.getInputStream()) {
            validateStream(format, input, file.getSize());
            var digest =
                    com.reform.platform.common.StreamDigest.copy(
                            content, java.io.OutputStream.nullOutputStream(), file.getSize());
            if (digest.size() != file.getSize()) throw Values.bad("文件长度与声明不一致");
            return new FileData(name, format, file, digest.size(), digest.sha256());
        } catch (java.io.IOException error) {
            throw Values.bad("无法读取文件");
        }
    }

    private static void validateStream(String format, java.io.InputStream raw, long length)
            throws java.io.IOException {
        var input = new java.io.BufferedInputStream(raw);
        if (format.equals("glb")) {
            byte[] header = input.readNBytes(20);
            if (header.length != 20) throw Values.bad("GLB头不完整");
            var b = ByteBuffer.wrap(header).order(ByteOrder.LITTLE_ENDIAN);
            if (b.getInt() != 0x46546c67
                    || b.getInt() != 2
                    || Integer.toUnsignedLong(b.getInt()) != length) throw Values.bad("无效GLB文件");
            int size = b.getInt();
            if (size < 2
                    || size > 16 * 1024 * 1024
                    || size + 20L > length
                    || b.getInt() != 0x4e4f534a) throw Values.bad("GLB JSON段缺失或超过16MiB");
            byte[] json = input.readNBytes(size);
            if (json.length != size) throw Values.bad("GLB JSON段被截断");
            validateGlbJson(json);
        } else if (format.equals("stl") || format.equals("obj")) {
            input.mark(84);
            byte[] header = input.readNBytes(84);
            if (format.equals("stl")
                    && header.length == 84
                    && length > 84
                    && 84L
                                    + 50L
                                            * Integer.toUnsignedLong(
                                                    ByteBuffer.wrap(header)
                                                            .order(ByteOrder.LITTLE_ENDIAN)
                                                            .getInt(80))
                            == length) return;
            input.reset();
            boolean vertex = false,
                    face = false,
                    solid = false,
                    facet = false,
                    end = false,
                    first = true;
            try (var reader =
                    new java.io.BufferedReader(
                            new java.io.InputStreamReader(input, StandardCharsets.UTF_8))) {
                var vertexPattern = java.util.regex.Pattern.compile("^v\\s+[-+0-9.]");
                var facePattern = java.util.regex.Pattern.compile("^f\\s+[-+]?\\d");
                char[] block = new char[8192];
                var line = new StringBuilder();
                for (int count; (count = reader.read(block)) != -1; ) {
                    for (int i = 0; i < count; i++) {
                        char ch = block[i];
                        if (ch == 0) throw Values.bad("文本模型含非法空字节");
                        if (ch != '\n' && ch != '\r') {
                            if (line.length() < 65536) line.append(ch);
                            continue;
                        }
                        if (line.isEmpty()) continue;
                        if (format.equals("obj")) {
                            vertex = vertex || vertexPattern.matcher(line).find();
                            face = face || facePattern.matcher(line).find();
                        } else {
                            if (first && !line.toString().isBlank()) {
                                solid = line.toString().stripLeading().startsWith("solid");
                                first = false;
                            }
                            facet = facet || line.indexOf("facet") >= 0;
                            end = end || line.indexOf("endsolid") >= 0;
                        }
                        line.setLength(0);
                    }
                }
                if (format.equals("obj")) {
                    if (!(vertex || vertexPattern.matcher(line).find())
                            || !(face || facePattern.matcher(line).find()))
                        throw Values.bad("OBJ必须包含顶点和面");
                } else if (!(solid || (first && line.toString().stripLeading().startsWith("solid")))
                        || !(facet || line.indexOf("facet") >= 0)
                        || !(end || line.indexOf("endsolid") >= 0)) throw Values.bad("无效STL文件");
            }
        } else if (format.equals("ply")) validatePly(input.readNBytes(65536));
        else if (format.equals("zip")) ModelBundleAdmission.validate(input, length);
        else if (format.equals("json")) {
            try {
                Values.JSON.readTree(input);
            } catch (Exception e) {
                throw Values.bad("报告必须为有效JSON");
            }
        }
    }

    public static void validate(String format, byte[] bytes) {
        try {
            validateStream(format, new java.io.ByteArrayInputStream(bytes), bytes.length);
        } catch (java.io.IOException e) {
            throw Values.bad("无法读取文件");
        }
    }

    private static void validatePly(byte[] bytes) {
        // This bounded admission check is not a geometry parser. Worker validates every
        // count/property/index.
        String prefix =
                new String(bytes, 0, Math.min(bytes.length, 64 * 1024), StandardCharsets.US_ASCII);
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
    }

    private static void validateGlbJson(byte[] json) {
        try {
            var root = Values.JSON.readTree(json);
            if (root == null || !root.isObject()) throw Values.bad("GLB JSON段不合法");
            for (String group : Set.of("buffers", "images")) {
                var nodes = root.get(group);
                if (nodes != null)
                    for (var node : nodes) {
                        var uri = node.get("uri");
                        if (uri != null && !uri.asText().startsWith("data:"))
                            throw Values.bad("GLB不允许外部资源引用");
                    }
            }
        } catch (org.springframework.web.server.ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            throw Values.bad("GLB JSON段不合法");
        }
    }
}
