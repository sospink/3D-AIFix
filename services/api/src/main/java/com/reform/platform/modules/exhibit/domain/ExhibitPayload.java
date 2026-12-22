package com.reform.platform.modules.exhibit.domain;

import com.reform.platform.common.Values;
import java.io.*;
import java.nio.*;
import java.util.*;
import javax.imageio.ImageIO;
import tools.jackson.databind.JsonNode;

/** Inspect the bytes before attaching a file. Exhibition models are self-contained GLB2. */
public record ExhibitPayload(String contentType, boolean animated) {
    public static final String TURNTABLE_CLIP = "REFORM_PRESET_TURNTABLE";
    public static final int MODEL_LIMIT = 100 * 1024 * 1024, IMAGE_LIMIT = 8 * 1024 * 1024;

    public static int limit(String kind) {
        return switch (kind) {
            case "MODEL" -> MODEL_LIMIT;
            case "REFERENCE", "COVER" -> IMAGE_LIMIT;
            default -> throw Values.bad("未知展示文件类型");
        };
    }

    public static ExhibitPayload inspect(String kind, byte[] data) {
        if (data.length == 0 || data.length > limit(kind)) throw Values.bad("展示文件大小超出范围");
        return kind.equals("MODEL") ? model(data, false) : image(data);
    }

    /** Local exhibition clips turn the entire object, not a character skeleton. */
    public static ExhibitPayload inspectTurntable(byte[] data) {
        if (data.length == 0 || data.length > MODEL_LIMIT) throw Values.bad("展示文件大小超出范围");
        return model(data, true);
    }

    private static ExhibitPayload image(byte[] data) {
        try (var input = ImageIO.createImageInputStream(new ByteArrayInputStream(data))) {
            var readers = ImageIO.getImageReaders(input);
            if (!readers.hasNext()) throw Values.bad("参考图和封面需要 PNG 或 JPEG");
            var reader = readers.next();
            try {
                reader.setInput(input);
                String format = reader.getFormatName().toLowerCase(Locale.ROOT);
                int w = reader.getWidth(0), h = reader.getHeight(0);
                if (!Set.of("png", "jpeg", "jpg").contains(format)
                        || w > 8192
                        || h > 8192
                        || (long) w * h > 20_000_000) throw Values.bad("图片格式或尺寸不支持");
                reader.read(0);
                return new ExhibitPayload(format.equals("png") ? "image/png" : "image/jpeg", false);
            } finally {
                reader.dispose();
            }
        } catch (IOException e) {
            throw Values.bad("图片无法解码");
        }
    }

    private static ExhibitPayload model(byte[] data, boolean turntable) {
        try {
            var b = ByteBuffer.wrap(data).order(ByteOrder.LITTLE_ENDIAN);
            if (b.getInt() != 0x46546c67 || b.getInt() != 2 || b.getInt() != data.length)
                throw new IllegalArgumentException();
            int jsonSize = b.getInt();
            if (jsonSize <= 0
                    || jsonSize > 8 * 1024 * 1024
                    || jsonSize % 4 != 0
                    || b.getInt() != 0x4e4f534a
                    || jsonSize > b.remaining() - 8) throw new IllegalArgumentException();
            byte[] json = new byte[jsonSize];
            b.get(json);
            JsonNode doc = Values.JSON.readTree(json);
            int length = b.getInt();
            if (b.getInt() != 0x004e4942
                    || length != b.remaining()
                    || length <= 0
                    || !"2.0".equals(doc.path("asset").path("version").asString(""))
                    || doc.path("buffers").size() != 1
                    || doc.path("meshes").size() < 1
                    || doc.path("nodes").size() < 1
                    || doc.path("scenes").size() < 1
                    || doc.path("extensionsRequired").size() > 0
                    || doc.path("buffers").get(0).has("uri")) throw new IllegalArgumentException();
            var views = doc.path("bufferViews");
            if (views.size() == 0 || views.size() > 32768) throw new IllegalArgumentException();
            for (var v : views) {
                long offset = v.path("byteOffset").asLong(0),
                        size = v.path("byteLength").asLong(-1);
                if (offset < 0
                        || size <= 0
                        || offset > length - size
                        || v.path("buffer").asInt(-1) != 0) throw new IllegalArgumentException();
            }
            if (doc.path("images").size() > 32) throw new IllegalArgumentException();
            long imagePixels = 0;
            for (var image : doc.path("images")) {
                int idx = image.path("bufferView").asInt(-1);
                if (image.has("uri")
                        || idx < 0
                        || idx >= views.size()
                        || !Set.of("image/jpeg", "image/png")
                                .contains(image.path("mimeType").asString("")))
                    throw new IllegalArgumentException();
                JsonNode view = views.get(idx);
                int start = b.position() + view.path("byteOffset").asInt(0),
                        size = view.path("byteLength").asInt();
                try (var in =
                        ImageIO.createImageInputStream(
                                new ByteArrayInputStream(data, start, size))) {
                    var readers = ImageIO.getImageReaders(in);
                    if (!readers.hasNext()) throw new IllegalArgumentException();
                    var reader = readers.next();
                    try {
                        reader.setInput(in);
                        int w = reader.getWidth(0), h = reader.getHeight(0);
                        if (w > 8192
                                || h > 8192
                                || !(reader.getFormatName().equalsIgnoreCase("png")
                                        || reader.getFormatName().equalsIgnoreCase("jpeg")))
                            throw new IllegalArgumentException();
                        imagePixels += (long) w * h;
                    } finally {
                        reader.dispose();
                    }
                } catch (IOException ex) {
                    throw new IllegalArgumentException(ex);
                }
            }
            if (imagePixels > 48_000_000) throw new IllegalArgumentException();
            var accessors = doc.path("accessors");
            for (var accessor : accessors) {
                if (accessor.path("count").asInt(-1) < 1
                        || accessor.path("count").asLong() > 4_000_000)
                    throw new IllegalArgumentException();
                var vi = accessor.path("bufferView").asInt(-1);
                if (vi < 0 || vi >= views.size() || accessor.has("sparse"))
                    throw new IllegalArgumentException();
                int component =
                        switch (accessor.path("componentType").asInt()) {
                            case 5120, 5121 -> 1;
                            case 5122, 5123 -> 2;
                            case 5125, 5126 -> 4;
                            default -> throw new IllegalArgumentException();
                        };
                int width =
                        component
                                * switch (accessor.path("type").asString("")) {
                                    case "SCALAR" -> 1;
                                    case "VEC2" -> 2;
                                    case "VEC3" -> 3;
                                    case "VEC4" -> 4;
                                    case "MAT4" -> 16;
                                    default -> throw new IllegalArgumentException();
                                };
                var view = views.get(vi);
                long stride = view.path("byteStride").asLong(width),
                        offset = accessor.path("byteOffset").asLong(0);
                if (offset < 0
                        || stride < width
                        || stride > 252
                        || offset + (accessor.path("count").asLong() - 1) * stride + width
                                > view.path("byteLength").asLong())
                    throw new IllegalArgumentException();
            }
            boolean skinned = false;
            for (var mesh : doc.path("meshes")) {
                if (mesh.path("primitives").size() == 0) throw new IllegalArgumentException();
                for (var primitive : mesh.path("primitives")) {
                    var attr = primitive.path("attributes");
                    int position = attr.path("POSITION").asInt(-1);
                    if (position < 0 || position >= accessors.size())
                        throw new IllegalArgumentException();
                    skinned |= attr.has("JOINTS_0") && attr.has("WEIGHTS_0");
                }
            }
            var joints = new HashSet<Integer>();
            for (var skin : doc.path("skins")) {
                for (var joint : skin.path("joints")) {
                    if (joint.asInt(-1) < 0 || joint.asInt() >= doc.path("nodes").size())
                        throw new IllegalArgumentException();
                    joints.add(joint.asInt());
                }
            }
            boolean hasMotion = false, hasTurntable = false;
            for (var clip : doc.path("animations")) {
                for (var ch : clip.path("channels")) {
                    int sampler = ch.path("sampler").asInt(-1),
                            target = ch.path("target").path("node").asInt(-1);
                    if (sampler < 0
                            || sampler >= clip.path("samplers").size()
                            || target < 0
                            || target >= doc.path("nodes").size())
                        throw new IllegalArgumentException();
                    var sample = clip.path("samplers").get(sampler);
                    int in = sample.path("input").asInt(-1), out = sample.path("output").asInt(-1);
                    if (in < 0
                            || out < 0
                            || in >= accessors.size()
                            || out >= accessors.size()
                            || !"SCALAR".equals(accessors.get(in).path("type").asString("")))
                        throw new IllegalArgumentException();
                    hasMotion |=
                            joints.contains(target)
                                    && Set.of("rotation", "translation", "scale")
                                            .contains(ch.path("target").path("path").asString(""));
                    hasTurntable |=
                            turntable
                                    && doc.path("animations").size() == 1
                                    && clip.path("channels").size() == 1
                                    && TURNTABLE_CLIP.equals(clip.path("name").asString(""))
                                    && "rotation"
                                            .equals(ch.path("target").path("path").asString(""))
                                    && "VEC4".equals(accessors.get(out).path("type").asString(""))
                                    && accessors.get(in).path("componentType").asInt() == 5126
                                    && accessors.get(out).path("componentType").asInt() == 5126
                                    && accessors.get(in).path("count").asInt() == 5
                                    && accessors.get(out).path("count").asInt() == 5
                                    && doc.path("scenes")
                                                    .path(doc.path("scene").asInt(0))
                                                    .path("nodes")
                                                    .path(0)
                                                    .asInt(-1)
                                            == target
                                    && doc.path("nodes").get(target).path("children").size() == 1;
                }
            }
            return new ExhibitPayload(
                    "model/gltf-binary", turntable ? hasTurntable : skinned && hasMotion);
        } catch (RuntimeException ex) {
            throw Values.bad("展示模型需要完整、内嵌资源的 GLB 2.0 文件");
        }
    }
}
