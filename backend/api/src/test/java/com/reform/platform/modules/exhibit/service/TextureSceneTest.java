package com.reform.platform.modules.exhibit.service;

import static org.junit.jupiter.api.Assertions.*;

import com.reform.platform.common.Values;
import java.nio.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.node.*;

class TextureSceneTest {
    private static final float[] POINTS = {0, 0, 0, 1, 0, -1, 0, 1, 0};

    private static byte[] scene(List<?> nodes, List<?> roots) {
        var bin = ByteBuffer.allocate(108).order(ByteOrder.LITTLE_ENDIAN);
        for (float value : POINTS) bin.putFloat(value);
        for (int i = 0; i < 3; i++) {
            bin.putFloat(.70710677f);
            bin.putFloat(0);
            bin.putFloat(.70710677f);
        }
        for (int i = 0; i < POINTS.length; i++) bin.putFloat(POINTS[i] + (i % 3 == 2 ? 2 : 0));
        var views = new ArrayList<Map<String, Integer>>();
        var accessors = new ArrayList<Map<String, Object>>();
        for (int i = 0; i < 3; i++) {
            views.add(Map.of("buffer", 0, "byteOffset", 36 * i, "byteLength", 36));
            accessors.add(
                    Map.of("type", "VEC3", "count", 3, "componentType", 5126, "bufferView", i));
        }
        var a = Map.of("attributes", Map.of("POSITION", 0, "NORMAL", 1), "material", 0);
        var b = Map.of("attributes", Map.of("POSITION", 2), "material", 1);
        var doc =
                Map.of(
                        "asset",
                        Map.of("version", "2.0"),
                        "scene",
                        1,
                        "scenes",
                        List.of(Map.of("nodes", List.of()), Map.of("nodes", roots)),
                        "nodes",
                        nodes,
                        "meshes",
                        List.of(
                                Map.of("primitives", List.of(a, b)),
                                Map.of("primitives", List.of(b))),
                        "materials",
                        List.of(Map.of(), Map.of()),
                        "accessors",
                        accessors,
                        "bufferViews",
                        views,
                        "buffers",
                        List.of(Map.of("byteLength", bin.capacity())));
        byte[] json = Values.JSON.writeValueAsBytes(doc);
        int padded = (json.length + 3) & ~3;
        int length = 28 + padded + bin.capacity();
        var container = ByteBuffer.allocate(length).order(ByteOrder.LITTLE_ENDIAN);
        container
                .putInt(0x46546c67)
                .putInt(2)
                .putInt(length)
                .putInt(padded)
                .putInt(0x4e4f534a)
                .put(json);
        while (container.position() < 20 + padded) container.put((byte) ' ');
        container.putInt(bin.capacity()).putInt(0x004e4942).put(bin.array());
        return container.array();
    }

    @Test
    void flattensDefaultSceneIncludingHierarchyInstancesAndMirroredNormals() {
        var input =
                scene(
                        List.of(
                                Map.of(
                                        "translation",
                                        List.of(10, 0, 0),
                                        "children",
                                        List.of(1, 2, 3)),
                                Map.of("mesh", 0, "scale", List.of(-2, 3, 1)),
                                Map.of("mesh", 0, "translation", List.of(0, 6, 0)),
                                Map.of("mesh", 1)),
                        List.of(0));
        byte[] normalized = TextureGlb.prepare(input);
        TextureCoverage.verify(input, normalized);
        var mesh = TextureGlb.read(normalized);
        assertEquals(5, mesh.faces());
        var triangles = new ArrayList<float[]>();
        mesh.triangles(t -> triangles.add(t.clone()));
        assertArrayEquals(new float[] {10, 0, 0, 10, 3, 0, 8, 0, -1}, triangles.get(0));
        assertArrayEquals(new float[] {10, 6, 0, 11, 6, -1, 10, 7, 0}, triangles.get(2));
        assertArrayEquals(new float[] {10, 0, 2, 11, 0, 1, 10, 1, 2}, triangles.get(4));
        var glb = ByteBuffer.wrap(normalized).order(ByteOrder.LITTLE_ENDIAN);
        int jsonBytes = glb.getInt(12);
        var doc = Values.JSON.readTree(Arrays.copyOfRange(normalized, 20, 20 + jsonBytes));
        assertEquals(1, doc.path("meshes").size());
        assertEquals(1, doc.path("nodes").size());
        assertEquals(1, doc.path("meshes").get(0).path("primitives").size());
        int at = 28 + jsonBytes + 12;
        assertEquals(-.4472136, glb.getFloat(at), 1e-6);
        assertEquals(.8944272, glb.getFloat(at + 8), 1e-6);
    }

    @Test
    void refusesInvalidCyclesSharedNodesAndSingularMeshTransforms() {
        for (var nodes :
                List.of(
                        List.of(Map.of("mesh", 0, "children", List.of(0))),
                        List.of(Map.of("mesh", 0, "scale", List.of(0, 1, 1))),
                        List.of(Map.of("children", List.of(1, 1)), Map.of("mesh", 1))))
            assertThrows(
                    ExhibitCloudException.class,
                    () -> TextureGlb.prepare(scene(nodes, List.of(0))));
    }
}
