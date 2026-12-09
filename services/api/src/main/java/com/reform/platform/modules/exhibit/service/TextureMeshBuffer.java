package com.reform.platform.modules.exhibit.service;

import com.reform.platform.common.Values;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.*;

/**
 * Writes the geometry-only supplier copy. Texture generation owns its replacement UVs and
 * materials.
 */
final class TextureMeshBuffer {
    private final int vertexCount, faceCount, stride;
    private final boolean normals;
    private final ByteBuffer binary;
    private final float[] min = {
        Float.POSITIVE_INFINITY, Float.POSITIVE_INFINITY, Float.POSITIVE_INFINITY
    };
    private final float[] max = {
        Float.NEGATIVE_INFINITY, Float.NEGATIVE_INFINITY, Float.NEGATIVE_INFINITY
    };
    private int vertexCursor, indexCursor;

    TextureMeshBuffer(int vertexCount, int faceCount, boolean normals) {
        this.vertexCount = vertexCount;
        this.faceCount = faceCount;
        this.normals = normals;
        stride = normals ? 24 : 12;
        long length = (long) stride * vertexCount + 12L * faceCount;
        if (length + 1024 >= 50_000_000L)
            throw new ExhibitCloudException("SOURCE_EXCEEDS_PROVIDER_LIMIT", false);
        binary = ByteBuffer.allocate((int) length).order(ByteOrder.LITTLE_ENDIAN);
    }

    void vertex(float[] position, int offset, float[] normal) {
        for (int j = 0; j < 3; j++) {
            float value = position[offset + j];
            min[j] = Math.min(min[j], value);
            max[j] = Math.max(max[j], value);
            binary.putFloat(vertexCursor, value);
            vertexCursor += 4;
        }
        if (normals)
            for (float value : normal) {
                binary.putFloat(vertexCursor, value);
                vertexCursor += 4;
            }
    }

    void index(int vertex) {
        binary.putInt(vertexCount * stride + 4 * indexCursor++, vertex);
    }

    static void faceNormal(float[] xyz, float[] normal) {
        double ax = (double) xyz[3] - xyz[0],
                ay = (double) xyz[4] - xyz[1],
                az = (double) xyz[5] - xyz[2];
        double bx = (double) xyz[6] - xyz[0],
                by = (double) xyz[7] - xyz[1],
                bz = (double) xyz[8] - xyz[2];
        double x = ay * bz - az * by,
                y = az * bx - ax * bz,
                z = ax * by - ay * bx,
                len = Math.hypot(Math.hypot(x, y), z);
        if (len == 0) {
            normal[0] = 0;
            normal[1] = 0;
            normal[2] = 1;
            return;
        }
        normal[0] = (float) (x / len);
        normal[1] = (float) (y / len);
        normal[2] = (float) (z / len);
    }

    byte[] glb() {
        var accessors = new ArrayList<Map<String, Object>>();
        accessors.add(
                Map.of(
                        "bufferView",
                        0,
                        "componentType",
                        5126,
                        "type",
                        "VEC3",
                        "count",
                        vertexCount,
                        "min",
                        min,
                        "max",
                        max));
        if (normals)
            accessors.add(
                    Map.of(
                            "bufferView",
                            0,
                            "byteOffset",
                            12,
                            "componentType",
                            5126,
                            "type",
                            "VEC3",
                            "count",
                            vertexCount));
        int indexAccessor = accessors.size();
        accessors.add(
                Map.of(
                        "bufferView",
                        1,
                        "componentType",
                        5125,
                        "type",
                        "SCALAR",
                        "count",
                        faceCount * 3));
        var views =
                List.of(
                        Map.of(
                                "buffer",
                                0,
                                "byteLength",
                                vertexCount * stride,
                                "byteStride",
                                stride,
                                "target",
                                34962),
                        Map.of(
                                "buffer",
                                0,
                                "byteOffset",
                                vertexCount * stride,
                                "byteLength",
                                12 * faceCount,
                                "target",
                                34963));
        var attributes = normals ? Map.of("POSITION", 0, "NORMAL", 1) : Map.of("POSITION", 0);
        var geometry =
                Map.of(
                        "asset",
                        Map.of("version", "2.0"),
                        "scene",
                        0,
                        "scenes",
                        List.of(Map.of("nodes", List.of(0))),
                        "nodes",
                        List.of(Map.of("mesh", 0)),
                        "meshes",
                        List.of(
                                Map.of(
                                        "primitives",
                                        List.of(
                                                Map.of(
                                                        "attributes",
                                                        attributes,
                                                        "indices",
                                                        indexAccessor)))),
                        "accessors",
                        accessors,
                        "bufferViews",
                        views,
                        "buffers",
                        List.of(Map.of("byteLength", binary.capacity())));
        byte[] json = Values.JSON.writeValueAsBytes(geometry);
        int padded = (json.length + 3) & ~3;
        int length = 28 + padded + binary.capacity();
        if (length >= 50_000_000)
            throw new ExhibitCloudException("SOURCE_EXCEEDS_PROVIDER_LIMIT", false);
        ByteBuffer glb = ByteBuffer.allocate(length).order(ByteOrder.LITTLE_ENDIAN);
        glb.putInt(0x46546c67).putInt(2).putInt(length).putInt(padded).putInt(0x4e4f534a).put(json);
        while (glb.position() < 20 + padded) glb.put((byte) ' ');
        glb.putInt(binary.capacity()).putInt(0x004e4942).put(binary.array());
        return glb.array();
    }
}
