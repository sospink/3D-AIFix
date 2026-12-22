package com.reform.platform.modules.exhibit.service;

import com.reform.platform.modules.exhibit.domain.ExhibitPayload;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Locale;
import javax.imageio.ImageIO;
import tools.jackson.databind.node.ObjectNode;

/** A small, explicit palette. Both the local study and the GLB material use the same swatch. */
enum PresetFinish {
    BRONZE("青铜", 0xAF905D, .77, .41),
    CLAY("陶土", 0xB56944, .02, .88),
    JADE("白玉", 0xB6D8C9, .04, .36);

    private final String title;
    private final int rgb;
    private final double metallic;
    private final double roughness;

    PresetFinish(String title, int rgb, double metallic, double roughness) {
        this.title = title;
        this.rgb = rgb;
        this.metallic = metallic;
        this.roughness = roughness;
    }

    static PresetFinish fromPrompt(String prompt) {
        String text = prompt.toLowerCase(Locale.ROOT);
        if (text.contains("陶") || text.contains("clay") || text.contains("terracotta")) return CLAY;
        if (text.contains("玉") || text.contains("jade")) return JADE;
        return BRONZE;
    }

    static PresetFinish matching(byte[] reference, String prompt) throws IOException {
        if (!prompt.isBlank()) return fromPrompt(prompt);
        var image = read(reference);
        long r = 0, g = 0, b = 0;
        for (int y = 0; y < image.getHeight(); y += 4) {
            for (int x = 0; x < image.getWidth(); x += 4) {
                int pixel = image.getRGB(x, y);
                if ((pixel >>> 24) < 128) continue;
                r += pixel >>> 16 & 255;
                g += pixel >>> 8 & 255;
                b += pixel & 255;
            }
        }
        if (g > r * 1.04 || b > r * 1.04) return JADE;
        return r > g * 1.43 ? CLAY : BRONZE;
    }

    private static BufferedImage read(byte[] reference) throws IOException {
        ExhibitPayload.inspect("REFERENCE", reference);
        return ImageIO.read(new ByteArrayInputStream(reference));
    }

    byte[] reference(byte[] source) throws IOException {
        var photo = read(source);
        double scale = Math.min(1, 1024d / Math.max(photo.getWidth(), photo.getHeight()));
        int w = Math.max(1, (int) Math.round(photo.getWidth() * scale));
        int h = Math.max(1, (int) Math.round(photo.getHeight() * scale));
        var tinted = new BufferedImage(w, h, BufferedImage.TYPE_INT_ARGB);
        var graphics = tinted.createGraphics();
        try {
            graphics.setRenderingHint(
                    RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
            graphics.drawImage(photo, 0, 0, w, h, null);
        } finally {
            graphics.dispose();
        }
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                int pixel = tinted.getRGB(x, y);
                double luminance =
                        (.213 * (pixel >>> 16 & 255)
                                        + .715 * (pixel >>> 8 & 255)
                                        + .072 * (pixel & 255))
                                / 255;
                double factor = .12 + 1.21 * luminance;
                int result = pixel & 0xff000000;
                for (int shift = 0; shift <= 16; shift += 8)
                    result |=
                            Math.min(255, (int) Math.round((rgb >>> shift & 255) * factor))
                                    << shift;
                tinted.setRGB(x, y, result);
            }
        }
        var bytes = new ByteArrayOutputStream();
        ImageIO.write(tinted, "png", bytes);
        return bytes.toByteArray();
    }

    void material(ObjectNode material) {
        material.put("name", "RE:FORM 预置 · " + title).put("doubleSided", true);
        var pbr = material.putObject("pbrMetallicRoughness");
        pbr.put("metallicFactor", metallic).put("roughnessFactor", roughness);
        var color = pbr.putArray("baseColorFactor");
        for (int shift = 16; shift >= 0; shift -= 8) {
            double srgb = (rgb >>> shift & 255) / 255d;
            color.add(Math.pow((srgb + .055) / 1.055, 2.4));
        }
        color.add(1);
    }
}
