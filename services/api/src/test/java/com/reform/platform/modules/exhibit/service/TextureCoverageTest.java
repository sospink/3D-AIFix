package com.reform.platform.modules.exhibit.service;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.reform.platform.common.Values;
import com.reform.platform.modules.exhibit.entity.ExhibitStage;
import com.reform.platform.modules.exhibit.mapper.ExhibitStageMapper;
import java.nio.*;
import java.nio.file.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;

class TextureCoverageTest {
    private static byte[] mesh(float[] points, int[]... sections) {
        int count = points.length / 3;
        var views = new ArrayList<Map<String, Integer>>();
        var accessors = new ArrayList<Map<String, Object>>();
        var primitives = new ArrayList<Map<String, Object>>();
        int indices = Arrays.stream(sections).mapToInt(section -> section.length).sum();
        var bin =
                ByteBuffer.allocate(points.length * 4 + indices * 4).order(ByteOrder.LITTLE_ENDIAN);
        for (float v : points) bin.putFloat(v);
        views.add(Map.of("buffer", 0, "byteLength", points.length * 4));
        accessors.add(
                Map.of("bufferView", 0, "type", "VEC3", "componentType", 5126, "count", count));
        for (int[] section : sections) {
            int view = views.size();
            views.add(
                    Map.of(
                            "buffer",
                            0,
                            "byteOffset",
                            bin.position(),
                            "byteLength",
                            section.length * 4));
            accessors.add(
                    Map.of(
                            "bufferView",
                            view,
                            "componentType",
                            5125,
                            "type",
                            "SCALAR",
                            "count",
                            section.length));
            primitives.add(Map.of("attributes", Map.of("POSITION", 0), "indices", view));
            for (int v : section) bin.putInt(v);
        }
        byte[] json =
                Values.JSON.writeValueAsBytes(
                        Map.of(
                                "asset",
                                Map.of("version", "2.0"),
                                "buffers",
                                List.of(Map.of("byteLength", bin.capacity())),
                                "bufferViews",
                                views,
                                "accessors",
                                accessors,
                                "meshes",
                                List.of(Map.of("primitives", primitives)),
                                "nodes",
                                List.of(Map.of("mesh", 0)),
                                "scenes",
                                List.of(Map.of("nodes", List.of(0)))));
        int padded = (json.length + 3) & ~3;
        int size = 28 + padded + bin.capacity();
        var glb = ByteBuffer.allocate(size).order(ByteOrder.LITTLE_ENDIAN);
        glb.putInt(0x46546c67).putInt(2).putInt(size).putInt(padded).putInt(0x4e4f534a).put(json);
        while (glb.position() < 20 + padded) glb.put((byte) ' ');
        glb.putInt(bin.capacity()).putInt(0x004e4942).put(bin.array());
        return glb.array();
    }

    @Test
    void failedCoverageCannotReplaceTheExistingDraftModel() {
        var dao = mock(ExhibitStageMapper.class);
        var exhibits = mock(ExhibitService.class);
        var stages = new ExhibitStageService(dao, exhibits, null, null, null);
        float[] vertices = {0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1};
        byte[] source = mesh(vertices, new int[] {0, 1, 2}, new int[] {0, 2, 3});
        var stage = new ExhibitStage();
        stage.id = "task";
        stage.versionId = "draft";
        stage.actor = "editor";
        stage.revision = 2;
        stage.kind = "TEXTURE";
        stage.status = "TRANSFERRING";
        stage.leaseToken = "token";
        stage.sourceSha256 = ExhibitStageService.digest(source);
        stage.dueAt = java.time.Instant.now().plusSeconds(60);
        when(dao.lock(stage.id)).thenReturn(stage);
        when(exhibits.readInput("draft", "editor", 2, "SOURCE")).thenReturn(source);
        var failure =
                assertThrows(
                        ExhibitCloudException.class,
                        () -> stages.complete(stage, mesh(vertices, new int[] {0, 2, 3})));
        assertEquals("TEXTURE_GEOMETRY_MISMATCH", failure.getMessage());
        verify(exhibits, never())
                .attachGenerated(anyString(), anyString(), anyInt(), anyString(), any());
    }

    @Test
    void catchesDroppedOrReversedOrReplacedFacesEvenWithSameCounts() {
        float[] points = {0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1};
        byte[] original = mesh(points, new int[] {0, 1, 2}, new int[] {0, 2, 3});
        byte[] input = TextureGlb.prepare(original);
        assertEquals(2, TextureGlb.read(input).faces());
        TextureCoverage.verify(original, input);
        for (int[] invalid : new int[][] {{0, 1, 2}, {0, 1, 2, 0, 1, 2}, {0, 1, 2, 3, 2, 0}}) {
            var ex =
                    assertThrows(
                            ExhibitCloudException.class,
                            () -> TextureCoverage.verify(original, mesh(points, invalid)));
            assertEquals("TEXTURE_GEOMETRY_MISMATCH", ex.getMessage());
        }
        float[] split = Arrays.copyOf(points, 15);
        split[12] = 4e-7f;
        TextureCoverage.verify(original, mesh(split, new int[] {2, 3, 4, 1, 2, 0}));
        split[12] = 0.001f;
        assertThrows(
                ExhibitCloudException.class,
                () -> TextureCoverage.verify(original, mesh(split, new int[] {2, 3, 4, 1, 2, 0})));
    }

    @Test
    @EnabledIfSystemProperty(named = "textureFixtures", matches = ".+")
    void verifyActualVaseAndCloudOutput() throws Exception {
        var folder = Path.of(System.getProperty("textureFixtures"));
        byte[] original = Files.readAllBytes(folder.resolve("radial-adopted.glb")),
                missing = Files.readAllBytes(folder.resolve("radial-texture.glb"));
        byte[] normalized = TextureGlb.prepare(original);
        var header = ByteBuffer.wrap(normalized).order(ByteOrder.LITTLE_ENDIAN);
        var doc = Values.JSON.readTree(Arrays.copyOfRange(normalized, 20, 20 + header.getInt(12)));
        assertEquals(1, doc.path("meshes").get(0).path("primitives").size());
        assertEquals(86340, TextureGlb.read(normalized).faces());
        assertEquals(30571, TextureGlb.read(missing).faces());
        TextureCoverage.verify(original, normalized);
        assertThrows(
                ExhibitCloudException.class, () -> TextureCoverage.verify(normalized, missing));
        TextureCoverage.verify(
                normalized, Files.readAllBytes(folder.resolve("radial-blue-white-full.glb")));
    }

    @Test
    @EnabledIfSystemProperty(named = "textureArmadillo", matches = ".+")
    void verifyPreviouslyAcceptedBronzeTexture() throws Exception {
        var folder = Path.of(System.getProperty("textureArmadillo"));
        TextureCoverage.verify(
                Files.readAllBytes(folder.resolve("uv-input.glb")),
                Files.readAllBytes(folder.resolve("cloud-glb.glb")));
    }
}
