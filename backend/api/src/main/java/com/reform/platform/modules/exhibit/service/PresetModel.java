package com.reform.platform.modules.exhibit.service;

import com.reform.platform.common.Values;
import com.reform.platform.modules.exhibit.domain.ExhibitPayload;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/** Static material and root animation passes. All mesh accessors retain their original bytes. */
final class PresetModel {
    private PresetModel() {}

    static byte[] finish(byte[] source, PresetFinish finish) {
        var model = TextureGlb.read(source);
        var doc = model.copyDocument();
        finish.material(doc.putArray("materials").addObject());
        for (var mesh : doc.path("meshes")) {
            for (var primitive : mesh.path("primitives")) {
                ((ObjectNode) primitive).put("material", 0);
                ((ObjectNode) primitive.path("attributes")).remove("COLOR_0");
            }
        }
        return encode(doc, model.geometryBuffer(), new byte[0]);
    }

    static byte[] turntable(byte[] source) {
        if (ExhibitPayload.inspectTurntable(source).animated()) return source;
        var model = TextureGlb.read(source);
        var doc = model.copyDocument();
        var binary = model.geometryBuffer();
        double[] min = {Double.POSITIVE_INFINITY, Double.POSITIVE_INFINITY};
        double[] max = {Double.NEGATIVE_INFINITY, Double.NEGATIVE_INFINITY};
        model.triangles(
                xyz -> {
                    for (int i = 0; i < 9; i += 3) {
                        for (int axis = 0; axis < 2; axis++) {
                            double value = xyz[i + axis * 2];
                            min[axis] = Math.min(min[axis], value);
                            max[axis] = Math.max(max[axis], value);
                        }
                    }
                });
        double cx = (min[0] + max[0]) / 2, cz = (min[1] + max[1]) / 2;
        // Preserve the original pose and hierarchy, including off-centre scans.
        var nodes = (ArrayNode) doc.get("nodes");
        var scene = (ObjectNode) doc.path("scenes").get(doc.path("scene").asInt(0));
        int pivot = nodes.size();
        var pivotNode = nodes.addObject();
        pivotNode.putArray("translation").add(cx).add(0).add(cz);
        pivotNode.putArray("children").add(pivot + 1);
        var origin = nodes.addObject();
        origin.putArray("translation").add(-cx).add(0).add(-cz);
        origin.set("children", scene.get("nodes"));
        scene.putArray("nodes").add(pivot);

        var clip =
                doc.putArray("animations").addObject().put("name", ExhibitPayload.TURNTABLE_CLIP);
        int offset = binary.remaining();
        var times = append(doc, offset, 20, "SCALAR");
        times.putArray("min").add(0);
        times.putArray("max").add(16);
        append(doc, offset + 20, 80, "VEC4");
        int first = doc.path("accessors").size() - 2;
        clip.putArray("samplers")
                .addObject()
                .put("input", first)
                .put("output", first + 1)
                .put("interpolation", "LINEAR");
        clip.putArray("channels")
                .addObject()
                .put("sampler", 0)
                .putObject("target")
                .put("node", pivot)
                .put("path", "rotation");
        var keys = ByteBuffer.allocate(100).order(ByteOrder.LITTLE_ENDIAN);
        for (int k = 0; k <= 4; k++) keys.putFloat(k * 4f);
        for (int k = 0; k <= 4; k++) {
            double half = Math.PI * k / 4;
            keys.putFloat(0)
                    .putFloat((float) Math.sin(half))
                    .putFloat(0)
                    .putFloat((float) Math.cos(half));
        }
        return encode(doc, binary, keys.array());
    }

    private static ObjectNode append(ObjectNode doc, int start, int length, String type) {
        var views = (ArrayNode) doc.path("bufferViews");
        views.addObject().put("buffer", 0).put("byteOffset", start).put("byteLength", length);
        return ((ArrayNode) doc.path("accessors"))
                .addObject()
                .put("bufferView", views.size() - 1)
                .put("componentType", 5126)
                .put("type", type)
                .put("count", 5);
    }

    private static byte[] encode(ObjectNode doc, ByteBuffer binary, byte[] extra) {
        int binSize = binary.remaining() + extra.length;
        ((ObjectNode) doc.path("buffers").get(0)).put("byteLength", binSize);
        byte[] json = Values.JSON.writeValueAsBytes(doc);
        int padded = (json.length + 3) & ~3;
        int size = 28 + padded + binSize;
        if (size > ExhibitPayload.MODEL_LIMIT || (binSize & 3) != 0) throw TextureGlb.unsupported();
        var out = ByteBuffer.allocate(size).order(ByteOrder.LITTLE_ENDIAN);
        out.putInt(0x46546C67).putInt(2).putInt(size).putInt(padded).putInt(0x4E4F534A).put(json);
        while (out.position() < 20 + padded) out.put((byte) ' ');
        out.putInt(binSize).putInt(0x004E4942).put(binary).put(extra);
        return out.array();
    }
}
