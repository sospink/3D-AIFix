package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.reform.platform.common.Values;
import com.reform.platform.infrastructure.storage.ObjectStorageService;
import com.reform.platform.modules.archive.service.ArchiveExportService;
import com.reform.platform.modules.auth.service.Access;
import com.reform.platform.modules.project.service.DownloadPolicyService;
import com.reform.platform.modules.reference.service.VersionContextService;
import com.reform.platform.modules.repair.service.WorkflowService;
import com.reform.platform.modules.task.service.TaskService;
import com.reform.platform.modules.vision.service.ReferenceVisionService;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.zip.ZipInputStream;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.server.ResponseStatusException;

@SpringBootTest(classes = {AifixApplication.class, WorkflowIntegrationTest.Storage.class})
@AutoConfigureMockMvc
@ActiveProfiles("test")
class ArchiveExportIntegrationTest {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;
    @Autowired WorkflowService workflow;
    @Autowired TaskService tasks;
    @Autowired VersionContextService contexts;
    @Autowired ArchiveExportService exports;
    @Autowired ObjectStorageService storage;
    @Autowired Access access;
    @Autowired DownloadPolicyService policies;
    @Autowired ReferenceVisionService vision;
    @Autowired com.reform.platform.modules.blockchain.service.ArchiveEvidenceService evidence;
    WorkflowIntegrationTest fixture;

    @BeforeEach
    void setup() {
        fixture = new WorkflowIntegrationTest();
        fixture.mvc = mvc;
        fixture.db = db;
        fixture.flow = workflow;
        fixture.tasks = tasks;
        fixture.setup();
    }

    record Archive(String id, String asset, String version) {}

    Archive archive(boolean withImage) throws Exception {
        var asset = fixture.finishAnalysis(fixture.upload());
        String assetId = asset.get("id").toString(),
                version = asset.get("currentVersionId").toString();
        if (withImage) {
            var output = new ByteArrayOutputStream();
            ImageIO.write(new BufferedImage(2, 2, BufferedImage.TYPE_INT_RGB), "png", output);
            contexts.image(
                    assetId,
                    version,
                    0,
                    "归档时参考图",
                    "人工参考，不代表图像理解",
                    new MockMultipartFile(
                            "file", "reference.png", "image/png", output.toByteArray()),
                    "alice");
        }
        var plan = fixture.createDraft(asset);
        var result = fixture.finishRepair(plan, fixture.quality());
        var decision =
                workflow.decide(
                        assetId,
                        result.get("outputVersionId").toString(),
                        "ADOPT",
                        "合成测试，只有流程验收，无真实原貌精度声明",
                        "alice");
        return new Archive(decision.get("archiveId").toString(), assetId, version);
    }

    Map<String, byte[]> unzip(byte[] bytes) throws Exception {
        var result = new LinkedHashMap<String, byte[]>();
        try (var zip = new ZipInputStream(new ByteArrayInputStream(bytes))) {
            for (var entry = zip.getNextEntry(); entry != null; entry = zip.getNextEntry()) {
                assertFalse(entry.getName().startsWith("/"));
                assertFalse(entry.getName().contains(".."));
                assertNull(result.put(entry.getName(), zip.readAllBytes()));
            }
        }
        return result;
    }

    Map<String, Object> manifest(String id) {
        return Values.object(workflow.archive(id, "alice").get("manifest"));
    }

    void replaceManifest(String id, Map<String, Object> manifest) {
        db.update("UPDATE archives SET manifest_json=? WHERE id=?", Values.encode(manifest), id);
    }

    @Test
    void bundleDownloadsEveryFrozenFileWithIndependentIndexAndStableBytes() throws Exception {
        var archive = archive(false);
        byte[] first;
        java.nio.file.Path temporary;
        try (var bundle = exports.build(archive.id(), "viewer")) {
            temporary = bundle.path();
            first = Files.readAllBytes(temporary);
            assertTrue(Files.exists(temporary));
        }
        assertFalse(Files.exists(temporary));
        var entries = unzip(first);
        assertTrue(entries.containsKey("manifest.json"));
        assertTrue(entries.containsKey("README.txt"));
        assertEquals(
                Values.encode(manifest(archive.id())),
                new String(entries.get("manifest.json"), java.nio.charset.StandardCharsets.UTF_8));
        var index =
                Values.object(
                        new String(
                                entries.get("bundle-index.json"),
                                java.nio.charset.StandardCharsets.UTF_8));
        var files = (List<?>) index.get("files");
        assertEquals(8, files.size()); // SOURCE + canonical/preview/report +
        // candidate/patch/preview/report, deduplicated ancestors.
        for (Object raw : files) {
            var file = Values.object(raw);
            byte[] bytes = entries.get(file.get("path").toString());
            assertNotNull(bytes);
            assertEquals(((Number) file.get("byteSize")).longValue(), bytes.length);
            assertEquals(
                    file.get("sha256"),
                    HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)));
        }
        try (var bundle = exports.build(archive.id(), "viewer")) {
            assertArrayEquals(first, Files.readAllBytes(bundle.path()));
        }
        assertEquals(
                2,
                db.queryForObject(
                        "SELECT COUNT(*) FROM audit_events WHERE action_name='ARCHIVE_EXPORT_PREPARED' AND resource_id=?",
                        Integer.class,
                        archive.asset()));
    }

    @Test
    void accessIsCheckedForInfoAndDownloadAndArchivedProjectsRemainReadable() throws Exception {
        var archive = archive(false);
        mvc.perform(get("/api/v1/archives/" + archive.id() + "/export-info"))
                .andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/archives/" + archive.id() + "/export").with(user("bob")))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/archives/" + archive.id() + "/export-info").with(user("viewer")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.snapshotOnly").value(true));
        db.update("UPDATE projects SET status='ARCHIVED' WHERE id='p'");
        mvc.perform(get("/api/v1/archives/" + archive.id() + "/export").with(user("viewer")))
                .andExpect(status().isOk())
                .andExpect(content().contentType("application/zip"))
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(header().string("X-Content-Type-Options", "nosniff"));
        db.update("DELETE FROM project_members WHERE project_id='p' AND username='viewer'");
        mvc.perform(get("/api/v1/archives/" + archive.id() + "/export").with(user("viewer")))
                .andExpect(status().isNotFound());
    }

    @Test
    void removedHistoricalImageIsIncludedWithoutCopyingNewReferenceEdits() throws Exception {
        var archive = archive(true);
        var old = contexts.snapshot(archive.version());
        String reference =
                Values.object(((List<?>) old.get("references")).getFirst()).get("id").toString();
        contexts.delete(archive.asset(), archive.version(), reference, 1, "alice");
        contexts.create(
                archive.asset(), archive.version(), 2, "NOTE", "后加参考", "不属于旧归档", null, "alice");
        try (var bundle = exports.build(archive.id(), "viewer")) {
            var entries = unzip(Files.readAllBytes(bundle.path()));
            assertEquals(
                    1,
                    entries.keySet().stream()
                            .filter(name -> name.startsWith("references/"))
                            .count());
            assertFalse(
                    new String(
                                    entries.get("manifest.json"),
                                    java.nio.charset.StandardCharsets.UTF_8)
                            .contains("不属于旧归档"));
        }
        assertEquals(true, exports.info(archive.id(), "alice").get("includesReferenceImages"));
    }

    @Test
    void corruptedOrMissingObjectFailsBeforeSendingZipAndReleasesCapacity() throws Exception {
        var archive = archive(false);
        var source = Values.object(manifest(archive.id()).get("source"));
        var file = Values.object(((List<?>) source.get("files")).getFirst());
        String key =
                db.queryForObject(
                        "SELECT object_key FROM asset_files WHERE id=?",
                        String.class,
                        file.get("id"));
        storage.put(key, new byte[] {1, 2, 3}, "application/octet-stream");
        mvc.perform(get("/api/v1/archives/" + archive.id() + "/export").with(user("alice")))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error.message").value("归档关联文件完整性校验失败，未生成导出包"));
        storage.put(key, WorkflowIntegrationTest.OBJ, "application/octet-stream");
        try (var bundle = exports.build(archive.id(), "alice")) {
            assertTrue(Files.size(bundle.path()) > 0);
        }
        storage.delete(key);
        assertEquals(
                409,
                assertThrows(
                                ResponseStatusException.class,
                                () -> exports.build(archive.id(), "alice"))
                        .getStatusCode()
                        .value());
    }

    @Test
    void unsafeOriginalNamesCannotCreatePathsAndConflictingMetadataIsRejected() throws Exception {
        var archive = archive(false);
        var manifest = manifest(archive.id());
        // SOURCE is duplicated in ancestry. Keep its metadata coherent when testing path
        // sanitization.
        for (Object raw :
                List.of(manifest.get("source"), ((List<?>) manifest.get("ancestry")).getLast())) {
            var version = (Map<String, Object>) raw;
            ((Map<String, Object>) ((List<?>) version.get("files")).getFirst())
                    .put("name", "../../outside.obj");
        }
        replaceManifest(archive.id(), manifest);
        try (var bundle = exports.build(archive.id(), "alice")) {
            var entries = unzip(Files.readAllBytes(bundle.path()));
            assertFalse(entries.keySet().stream().anyMatch(name -> name.contains("outside")));
        }
        var bad = manifest(archive.id());
        var source = (Map<String, Object>) bad.get("source");
        ((Map<String, Object>) ((List<?>) source.get("files")).getFirst())
                .put("sha256", "0".repeat(64));
        replaceManifest(archive.id(), bad);
        assertEquals(
                409,
                assertThrows(
                                ResponseStatusException.class,
                                () -> exports.build(archive.id(), "alice"))
                        .getStatusCode()
                        .value());
    }

    @Test
    void sizeAndConcurrentBuildBoundsDoNotChangeArchiveOrDropCapacity() throws Exception {
        var archive = archive(false);
        var tiny =
                new ArchiveExportService(
                        workflow, contexts, access, policies, vision, evidence, 1, 128);
        assertEquals(
                413,
                assertThrows(ResponseStatusException.class, () -> tiny.info(archive.id(), "alice"))
                        .getStatusCode()
                        .value());
        var few =
                new ArchiveExportService(
                        workflow, contexts, access, policies, vision, evidence, 536870912, 1);
        assertEquals(
                413,
                assertThrows(ResponseStatusException.class, () -> few.build(archive.id(), "alice"))
                        .getStatusCode()
                        .value());
        try (var first = exports.build(archive.id(), "alice");
                var second = exports.build(archive.id(), "alice")) {
            assertEquals(
                    429,
                    assertThrows(
                                    ResponseStatusException.class,
                                    () -> exports.build(archive.id(), "alice"))
                            .getStatusCode()
                            .value());
        }
        try (var last = exports.build(archive.id(), "alice")) {
            assertTrue(Files.exists(last.path()));
        }
        assertEquals(1, db.queryForObject("SELECT COUNT(*) FROM archives", Integer.class));
    }
}
