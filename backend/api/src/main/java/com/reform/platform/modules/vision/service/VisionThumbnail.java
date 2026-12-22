package com.reform.platform.modules.vision.service;

import com.reform.platform.common.Values;
import com.reform.platform.modules.asset.service.ReferenceImages;
import java.awt.Color;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.Map;
import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageWriteParam;
import javax.imageio.stream.MemoryCacheImageInputStream;
import javax.imageio.stream.MemoryCacheImageOutputStream;

/** In-memory, metadata-free single-image transport; no original bytes enter a log or trace. */
public final class VisionThumbnail {
    private VisionThumbnail() {}

    public static final int MAX_EDGE = 768, MAX_BYTES = 384 * 1024;

    public record Image(byte[] bytes, String sha256, int width, int height) {
        public Map<String, Object> metadata() {
            Map<String, Object> result = new LinkedHashMap<>();
            result.put("sha256", sha256);
            result.put("width", width);
            result.put("height", height);
            result.put("byteSize", bytes.length);
            result.put("mimeType", "image/jpeg");
            result.put("alphaBackground", "WHITE");
            result.put("metadataStripped", true);
            result.put("exifOrientationApplied", false);
            return result;
        }
    }

    public static Image normalize(byte[] source) {
        if (source == null || source.length < 4 || source.length > ReferenceImages.MAX_BYTES)
            throw Values.bad("参考图片超过视觉传输原图预算");
        try (var input = new MemoryCacheImageInputStream(new ByteArrayInputStream(source))) {
            var readers = ImageIO.getImageReaders(input);
            if (!readers.hasNext()) throw Values.bad("参考图片无法解码");
            var reader = readers.next();
            try {
                String format = reader.getFormatName().toLowerCase(java.util.Locale.ROOT);
                if (!java.util.Set.of("png", "jpeg", "jpg").contains(format))
                    throw Values.bad("视觉传输仅接受PNG/JPEG图片");
                reader.setInput(input, true, true);
                int width = reader.getWidth(0), height = reader.getHeight(0);
                if (width < 1
                        || height < 1
                        || width > ReferenceImages.MAX_EDGE
                        || height > ReferenceImages.MAX_EDGE
                        || (long) width * height > ReferenceImages.MAX_PIXELS)
                    throw Values.bad("参考图片尺寸超过安全解码预算");
                var original = reader.read(0);
                if (original == null) throw Values.bad("参考图片无法完整解码");
                double factor = Math.min(1.0, (double) MAX_EDGE / Math.max(width, height));
                int targetWidth = Math.max(1, (int) Math.floor(width * factor)),
                        targetHeight = Math.max(1, (int) Math.floor(height * factor));
                for (int round = 0; round < 4; round++) {
                    var image =
                            new BufferedImage(
                                    targetWidth, targetHeight, BufferedImage.TYPE_INT_RGB);
                    var graphics = image.createGraphics();
                    try {
                        graphics.setColor(Color.WHITE);
                        graphics.fillRect(0, 0, targetWidth, targetHeight);
                        graphics.setRenderingHint(
                                RenderingHints.KEY_INTERPOLATION,
                                RenderingHints.VALUE_INTERPOLATION_BICUBIC);
                        graphics.drawImage(original, 0, 0, targetWidth, targetHeight, null);
                    } finally {
                        graphics.dispose();
                    }
                    for (float quality : new float[] {.82f, .70f, .58f, .46f}) {
                        var output = new ByteArrayOutputStream();
                        var writer = ImageIO.getImageWritersByFormatName("jpeg").next();
                        try (var stream = new MemoryCacheImageOutputStream(output)) {
                            writer.setOutput(stream);
                            var parameters = writer.getDefaultWriteParam();
                            parameters.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
                            parameters.setCompressionQuality(quality);
                            writer.write(null, new IIOImage(image, null, null), parameters);
                            stream.flush();
                        } finally {
                            writer.dispose();
                        }
                        byte[] bytes = output.toByteArray();
                        if (bytes.length <= MAX_BYTES)
                            return new Image(bytes, sha256(bytes), targetWidth, targetHeight);
                    }
                    targetWidth = Math.max(1, targetWidth * 3 / 4);
                    targetHeight = Math.max(1, targetHeight * 3 / 4);
                }
                throw Values.bad("无法将参考图片规范化到视觉传输预算");
            } finally {
                reader.dispose();
            }
        } catch (org.springframework.web.server.ResponseStatusException error) {
            throw error;
        } catch (Exception error) {
            throw Values.bad("参考图片规范化失败，请重新导出PNG/JPEG");
        }
    }

    public static String sha256(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (java.security.NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }
}
