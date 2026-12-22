package com.reform.platform.modules.exhibit.service;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.reform.platform.AifixApplication;
import com.reform.platform.common.Values;
import com.reform.platform.modules.exhibit.domain.ExhibitPayload;
import com.reform.platform.modules.exhibit.dto.ExhibitStageProtocol.*;
import com.reform.platform.modules.exhibit.vo.ExhibitVersionView;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.Map;
import java.util.UUID;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.env.ConfigurableEnvironment;
import org.springframework.core.env.MapPropertySource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.web.server.ResponseStatusException;

@SpringBootTest(
        classes = AifixApplication.class,
        properties = {
            "aifix.preset-mode=true",
            "EXHIBIT_ENABLED=false",
            "spring.datasource.url=jdbc:h2:mem:preset_exhibit;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
            "app.exhibit.tick-ms=3600000"
        })
@ActiveProfiles("test")
class PresetExhibitTest {
    @Autowired ExhibitCloudSettings settings;
    @Autowired ExhibitStageService stages;
    @Autowired JdbcTemplate db;
    @Autowired ConfigurableEnvironment environment;
    @MockitoBean ExhibitDispatcher scheduled;
    @MockitoBean ExhibitService versions;
    @MockitoBean ExhibitCosTransfer cos;
    @MockitoBean ExhibitProvider cloud;
    private final String version = UUID.randomUUID().toString();
    private ExhibitDispatcher dispatcher;

    @BeforeEach
    void init() {
        db.update("DELETE FROM exhibit_generation_stages");
        dispatcher = new ExhibitDispatcher(stages, cloud, cos, settings);
        var draft =
                new ExhibitVersionView(
                        version,
                        "arch",
                        "project",
                        "candidate",
                        "owner",
                        "实扫",
                        "DRAFT",
                        1,
                        "STATIC",
                        null,
                        "/model/content",
                        null,
                        "/ref/content",
                        null,
                        false);
        when(versions.get(version, "owner")).thenReturn(draft);
        when(versions.authorizeDraft(version, "owner", 1)).thenReturn(draft);
        when(versions.attachGenerated(eq(version), eq("owner"), eq(1), anyString(), any()))
                .thenReturn(draft);
        when(versions.attachPresetMotion(eq(version), eq("owner"), eq(1), any())).thenReturn(draft);
    }

    @AfterEach
    void teardown() {
        environment.getPropertySources().remove("switch");
        dispatcher.stop();
        verifyNoInteractions(cloud, cos);
    }

    private Submit request(String kind) {
        return new Submit(
                1,
                UUID.randomUUID().toString(),
                kind,
                kind.equals("TEXTURE") ? "" : "陶土 · 晴天",
                null,
                true,
                true);
    }

    private View runStage(String kind) {
        var request = request(kind);
        var receipt = stages.submit(version, "owner", request);
        assertTrue(receipt.preset());
        assertNull(stages.claim(true));
        dispatcher.process(stages.claim(false));
        var result = stages.submit(version, "owner", request);
        assertEquals(receipt.id(), result.id());
        assertEquals("SUCCEEDED", result.status(), result.errorCode());
        assertNull(result.providerId());
        assertFalse(result.resumable());
        return result;
    }

    @Test
    void fourStagesKeepTheDraftGeometryAndNeverConsumeCloudTickets() throws Exception {
        byte[] model = triangle();
        var original = new BufferedImage(160, 80, BufferedImage.TYPE_INT_RGB);
        var reference = new ByteArrayOutputStream();
        ImageIO.write(original, "png", reference);
        when(versions.readInput(version, "owner", 1, "REFERENCE"))
                .thenReturn(reference.toByteArray());
        runStage("REFERENCE");
        var image = ArgumentCaptor.forClass(byte[].class);
        verify(versions)
                .attachGenerated(eq(version), eq("owner"), eq(1), eq("REFERENCE"), image.capture());
        assertEquals(PresetFinish.CLAY, PresetFinish.matching(image.getValue(), ""));
        when(versions.readInput(version, "owner", 1, "REFERENCE")).thenReturn(image.getValue());
        when(versions.readInput(version, "owner", 1, "SOURCE")).thenReturn(model);
        runStage("TEXTURE");
        var material = ArgumentCaptor.forClass(byte[].class);
        verify(versions)
                .attachGenerated(eq(version), eq("owner"), eq(1), eq("MODEL"), material.capture());
        TextureCoverage.verify(model, material.getValue());
        when(versions.readInput(version, "owner", 1, "MODEL")).thenReturn(material.getValue());
        runStage("MOTION");
        var animation = ArgumentCaptor.forClass(byte[].class);
        verify(versions).attachPresetMotion(eq(version), eq("owner"), eq(1), animation.capture());
        checkTurntable(animation.getValue());
        assertEquals("晴日柱廊", runStage("SCENE").scene().title());
        assertEquals("雨后庭院", PresetScene.select("雨后小院").title());
        assertEquals(0, stages.quota(version, "owner").used());
    }

    @Test
    void changingModesCannotSendQueuedPresetsOrConsumeOldCloudJobs() {
        var local = stages.submit(version, "owner", request("MOTION"));
        environment
                .getPropertySources()
                .addFirst(
                        new MapPropertySource(
                                "switch",
                                Map.of(
                                        "aifix.preset-mode",
                                        "false",
                                        "EXHIBIT_ENABLED",
                                        "true",
                                        "EXHIBIT_TOKENHUB_KEY",
                                        "fixture")));
        assertNull(stages.claim(false));
        assertNull(stages.claim(true));
        stages.cancel(version, local.id(), "owner", new Revision(1));
        assertThrows(
                ResponseStatusException.class,
                () -> stages.submit(version, "owner", request("REFERENCE")));
        var live =
                stages.submit(
                        version,
                        "owner",
                        new Submit(1, UUID.randomUUID().toString(), "REFERENCE", "图片", null, true));
        assertFalse(live.preset());
        environment.getPropertySources().remove("switch");
        assertNull(stages.claim(false));
        assertNull(stages.claim(true));
        assertThrows(ResponseStatusException.class, settings::requireCloud);
        assertEquals("QUEUED", stages.list(version, "owner").getFirst().status());
    }

    @Test
    void expiredOrCancelledLocalLeaseCannotAttach() {
        var stage = stages.submit(version, "owner", request("MOTION"));
        var claimed = stages.claim(false);
        stages.cancel(version, stage.id(), "owner", new Revision(1));
        assertThrows(
                ResponseStatusException.class,
                () -> stages.completePreset(claimed, triangle(), null));
        verify(versions, never()).attachPresetMotion(anyString(), anyString(), anyInt(), any());
    }

    @Test
    @EnabledIfSystemProperty(named = "presetFixture", matches = ".+")
    void actualExhibit() throws Exception {
        byte[] source = Files.readAllBytes(Path.of(System.getProperty("presetFixture")));
        var finished = PresetModel.finish(source, PresetFinish.BRONZE);
        TextureCoverage.verify(source, finished);
        checkTurntable(PresetModel.turntable(finished));
    }

    private static void checkTurntable(byte[] animated) {
        assertTrue(ExhibitPayload.inspectTurntable(animated).animated());
        assertFalse(ExhibitPayload.inspect("MODEL", animated).animated());
        assertArrayEquals(animated, PresetModel.turntable(animated));
        var buf = ByteBuffer.wrap(animated).order(ByteOrder.LITTLE_ENDIAN);
        var doc = Values.JSON.readTree(Arrays.copyOfRange(animated, 20, 20 + buf.getInt(12)));
        assertEquals(
                ExhibitPayload.TURNTABLE_CLIP,
                doc.path("animations").get(0).get("name").asString());
        assertEquals(16f, buf.getFloat(animated.length - 84));
        assertEquals(1f, buf.getFloat(animated.length - 44), 1e-5);
        assertEquals(-1f, buf.getFloat(animated.length - 4), 1e-5);
    }

    private static byte[] triangle() {
        var mesh = new TextureMeshBuffer(3, 1, false);
        var xyz = new float[] {1, 1, 1, 2, 1, 1, 1, 2, 1};
        for (int i = 0; i < 3; i++) {
            mesh.vertex(xyz, i * 3, null);
            mesh.index(i);
        }
        return mesh.glb();
    }
}
