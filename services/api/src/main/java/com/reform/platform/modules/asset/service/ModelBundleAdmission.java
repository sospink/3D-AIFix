package com.reform.platform.modules.asset.service;

import com.reform.platform.common.Values;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.zip.ZipInputStream;

/**
 * Bounded admission only; the Worker independently parses OBJ/MTL and validates image resources.
 */
public final class ModelBundleAdmission {
    private static final long MAX_EXPANDED_BYTES = 150L * 1024 * 1024;

    private ModelBundleAdmission() {}

    public static void validate(byte[] raw) {
        if (raw.length < 4 || raw[0] != 'P' || raw[1] != 'K' || raw[2] != 3 || raw[3] != 4)
            throw Values.bad("ZIP必须包含一个OBJ及其材质资源");
        Set<String> names = new HashSet<>();
        long expanded = 0;
        int entries = 0, models = 0;
        byte[] block = new byte[8192];
        try (var zip = new ZipInputStream(new ByteArrayInputStream(raw))) {
            java.util.zip.ZipEntry entry;
            while ((entry = zip.getNextEntry()) != null) {
                if (++entries > 256) throw Values.bad("ZIP资源数量超过256项");
                String name = entry.getName();
                if (name == null
                        || name.isBlank()
                        || name.length() > 500
                        || name.startsWith("/")
                        || name.contains("\\")
                        || name.contains(":")
                        || name.chars().anyMatch(c -> c < 32)
                        || java.util.Arrays.stream(name.split("/"))
                                .anyMatch(part -> part.equals("..")))
                    throw Values.bad("ZIP含不安全的资源路径");
                if (!names.add(name.toLowerCase(Locale.ROOT))) throw Values.bad("ZIP含重复资源路径");
                if (!entry.isDirectory()) {
                    int dot = name.lastIndexOf('.');
                    String format = dot < 0 ? "" : name.substring(dot + 1).toLowerCase(Locale.ROOT);
                    if (!Set.of("obj", "mtl", "png", "jpg", "jpeg").contains(format))
                        throw Values.bad("ZIP仅支持OBJ、MTL与PNG/JPEG贴图");
                    if (format.equals("obj")) models++;
                }
                for (int read; (read = zip.read(block)) != -1; ) {
                    expanded += read;
                    if (expanded > MAX_EXPANDED_BYTES || expanded > Math.max(1L, raw.length) * 200)
                        throw Values.bad("ZIP解压规模或压缩比例超过处理限制");
                }
                zip.closeEntry();
            }
        } catch (IOException error) {
            throw Values.bad("ZIP损坏或压缩格式不支持");
        }
        if (models != 1) throw Values.bad("ZIP必须且只能包含一个OBJ模型");
    }
}
