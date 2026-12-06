package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.reform.platform.common.Values;
import com.reform.platform.modules.asset.service.ReferenceImages;
import com.reform.platform.modules.reference.service.VersionContextService;
import com.reform.platform.modules.repair.service.WorkflowService;
import com.reform.platform.modules.task.service.TaskService;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.zip.CRC32;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest(classes = {AifixApplication.class, WorkflowIntegrationTest.Storage.class})
@AutoConfigureMockMvc
@ActiveProfiles("test")
class VersionContextIntegrationTest {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;
    @Autowired WorkflowService flow;
    @Autowired TaskService tasks;
    @Autowired VersionContextService contexts;
    String asset, version;

    @BeforeEach
    void setup() {
        TestFixtures.reset(db);
        db.update(
                "INSERT INTO projects(id,owner_username,name,description,created_at) VALUES('context-p','alice','Context project','',CURRENT_TIMESTAMP)");
        for (String role : List.of("VIEWER", "REVIEWER", "EDITOR"))
            db.update(
                    "INSERT INTO project_members(project_id,username,member_role) VALUES('context-p',?,?)",
                    role.toLowerCase(),
                    role);
        var uploaded =
                flow.upload(
                        "context-p",
                        "Context model",
                        "mm",
                        "Y",
                        new MockMultipartFile(
                                "file",
                                "source.obj",
                                "application/octet-stream",
                                WorkflowIntegrationTest.OBJ),
                        "alice");
        asset = uploaded.get("id").toString();
        var task = tasks.claim("cpu", List.of("ANALYZE_MODEL"));
        Map<String, Object> analysis = new LinkedHashMap<>();
        analysis.put("kind", "MESH_ANALYSIS");
        analysis.put("units", "mm");
        analysis.put("upAxis", "Y");
        analysis.put("vertexCount", 3);
        analysis.put("faceCount", 1);
        analysis.put("supportedStrategies", List.of("planar_patch_v1"));
        analysis.put("boundaryLoops", List.of(Map.of("id", "B001"), Map.of("id", "B002")));
        tasks.complete(
                task.get("id").toString(),
                task.get("leaseToken").toString(),
                Map.of(
                        "kind",
                        "MESH_ANALYSIS",
                        "assetVersionId",
                        uploaded.get("currentVersionId"),
                        "analysis",
                        analysis,
                        "artifacts",
                        artifacts(task, "canonical", "preview", "report")));
        version = flow.detail(asset, "alice").get("currentVersionId").toString();
    }

    String path() {
        return "/api/v1/assets/" + asset + "/versions/" + version;
    }

    List<Map<String, Object>> tags(String role) {
        return List.of(
                Map.of("boundaryLoopId", "B001", "role", role, "name", "用户标记", "note", "用户提供的说明"),
                Map.of("boundaryLoopId", "B002", "role", "OPENING", "note", "正常开口"));
    }

    static byte[] image(String format) throws Exception {
        var output = new ByteArrayOutputStream();
        assertTrue(
                ImageIO.write(new BufferedImage(2, 3, BufferedImage.TYPE_INT_RGB), format, output));
        return output.toByteArray();
    }

    Map<String, Object> addImage(int revision) throws Exception {
        return contexts.image(
                asset,
                version,
                revision,
                "参考图",
                "人工查看，未识图",
                new MockMultipartFile("file", "reference.png", "text/html", image("png")),
                "alice");
    }

    Map<String, Object> firstRef(Map<String, Object> bundle) {
        return Values.object(((List<?>) bundle.get("references")).getFirst());
    }

    Map<String, Object> artifacts(Map<String, Object> task, String... roles) {
        Map<String, Object> output = new LinkedHashMap<>();
        for (String role : roles) {
            String format = role.equals("preview") ? "glb" : role.equals("report") ? "json" : "obj";
            byte[] bytes =
                    role.equals("preview")
                            ? WorkflowIntegrationTest.GLB
                            : role.equals("report")
                                    ? "{}".getBytes(StandardCharsets.UTF_8)
                                    : WorkflowIntegrationTest.OBJ;
            output.put(
                    role,
                    flow.artifact(
                                    task.get("id").toString(),
                                    task.get("leaseToken").toString(),
                                    role,
                                    new MockMultipartFile(
                                            "file",
                                            role + "." + format,
                                            "application/octet-stream",
                                            bytes))
                            .get("fileId"));
        }
        return output;
    }

    Map<String, Object> generateDraft() {
        var created = flow.createPlan(asset, "补齐B001并保护正常开口", "alice");
        var task = tasks.claimPlan("planner");
        var draft =
                Map.of(
                        "assetVersionId",
                        version,
                        "strategy",
                        "planar_patch_v1",
                        "assumptions",
                        List.of("人工确认局部平面"),
                        "requiresHumanConfirmation",
                        true,
                        "usesGPU",
                        false,
                        "candidateCount",
                        1,
                        "rationale",
                        "测试固定上下文",
                        "parameters",
                        Map.of("boundaryLoopId", "B001"));
        tasks.completePlan(
                task.get("id").toString(),
                task.get("leaseToken").toString(),
                Map.of(
                        "kind",
                        "AGENT_PLAN",
                        "status",
                        "DRAFT_REQUIRES_REVIEW",
                        "draft",
                        draft,
                        "evidenceSource",
                        "MESH_ANALYSIS",
                        "model",
                        "test",
                        "harnessVersion",
                        "0.2.3a3",
                        "observedToolNames",
                        List.of("get_asset_analysis", "get_repair_methods")));
        return flow.plan(created.get("id").toString(), "alice");
    }

    @Test
    void actualBoundaryTagsAreVersionBoundAndProtectedByRoleAndRevision() throws Exception {
        mvc.perform(get(path() + "/context").with(user("viewer")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.readOnly").value(true));
        mvc.perform(
                        put(path() + "/context")
                                .with(user("viewer"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        Values.encode(
                                                Map.of(
                                                        "revision",
                                                        0,
                                                        "selections",
                                                        tags("REPAIR"),
                                                        "protectionNote",
                                                        "保留已有几何"))))
                .andExpect(status().isForbidden());
        var changed = contexts.update(asset, version, 0, tags("REPAIR"), "保留所有观测几何", "editor");
        assertEquals(1, changed.get("revision"));
        assertTrue(
                (Boolean)
                        Values.object(changed.get("selectionContext"))
                                .get("preserveObservedGeometry"));
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () ->
                        contexts.update(
                                asset, version, 0, tags("OPENING"), "旧revision不能覆盖", "alice"));
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () ->
                        contexts.update(
                                asset,
                                version,
                                1,
                                List.of(Map.of("boundaryLoopId", "B999", "role", "REPAIR")),
                                "",
                                "alice"));
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () ->
                        contexts.update(
                                asset,
                                version,
                                1,
                                List.of(
                                        Map.of("boundaryLoopId", "B001", "role", "REPAIR"),
                                        Map.of("boundaryLoopId", "B001", "role", "OPENING")),
                                "",
                                "alice"));
        mvc.perform(get(path() + "/context").with(user("bob"))).andExpect(status().isNotFound());
        String source =
                db.queryForObject(
                        "SELECT id FROM asset_versions WHERE asset_id=? AND kind='SOURCE'",
                        String.class,
                        asset);
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () -> contexts.update(asset, source, 0, List.of(), "", "alice"));
    }

    @Test
    void jsonRevisionCannotBeMissingFractionalBooleanStringOrOutOfRange() throws Exception {
        for (String revision :
                new String[] {
                    "",
                    "\"revision\":1.5,",
                    "\"revision\":0.0,",
                    "\"revision\":true,",
                    "\"revision\":\"0\",",
                    "\"revision\":-1,",
                    "\"revision\":2147483647,"
                }) {
            mvc.perform(
                            put(path() + "/context")
                                    .with(user("alice"))
                                    .with(csrf())
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(
                                            "{"
                                                    + revision
                                                    + "\"selections\":[],\"protectionNote\":\"\"}"))
                    .andExpect(status().isBadRequest());
        }
        mvc.perform(
                        put(path() + "/context")
                                .with(user("alice"))
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"revision\":0,\"selections\":[]}"))
                .andExpect(status().isForbidden());
        assertEquals(0, contexts.bundle(asset, version, "alice").get("revision"));
    }

    @Test
    void validImagesUseTheirRealMimeAndArePreviewableOnlyInsideTheProject() throws Exception {
        var bundle = addImage(0);
        var ref = firstRef(bundle);
        var file = Values.object(ref.get("file"));
        String url = file.get("contentUrl").toString();
        assertEquals(1, bundle.get("revision"));
        assertEquals("IMAGE", ref.get("kind"));
        assertEquals("USER_PROVIDED", ref.get("source"));
        assertEquals(false, ref.get("visualAnalysisPerformed"));
        assertEquals(List.of(), ref.get("dimensions"));
        assertEquals("image/png", file.get("mimeType"));
        assertEquals(2, file.get("width"));
        assertEquals(3, file.get("height"));
        java.time.Instant.parse(ref.get("createdAt").toString());
        mvc.perform(get(url).with(user("viewer")))
                .andExpect(status().isOk())
                .andExpect(content().contentType("image/png"))
                .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                .andExpect(content().bytes(image("png")));
        mvc.perform(get(url).param("download", "true").with(user("viewer")))
                .andExpect(status().isOk())
                .andExpect(
                        header().string(
                                        "Content-Disposition",
                                        org.hamcrest.Matchers.startsWith("attachment")));
        mvc.perform(get(url).with(user("bob"))).andExpect(status().isNotFound());
        assertFalse(Values.encode(bundle).contains("object_key"));
        assertFalse(Values.encode(bundle).contains("references/" + asset + "/"));
        var jpeg =
                ReferenceImages.read(
                        new MockMultipartFile(
                                "file", "reference.jpeg", "image/png", image("jpeg")));
        assertEquals("image/jpeg", jpeg.mimeType());
    }

    @Test
    void nonImagesTruncatedFilesExternalFormatsAndPixelBombsAreRejected() throws Exception {
        for (var file :
                List.of(
                        new MockMultipartFile(
                                "file", "x.png", "image/png", "<svg onload='evil()'/>".getBytes()),
                        new MockMultipartFile(
                                "file",
                                "x.jpeg",
                                "image/jpeg",
                                "<html>not image</html>".getBytes()),
                        new MockMultipartFile("file", "x.svg", "image/svg+xml", image("png")),
                        new MockMultipartFile("file", "x.html", "text/html", image("png"))))
            assertThrows(
                    org.springframework.web.server.ResponseStatusException.class,
                    () -> contexts.image(asset, version, 0, "非法图片", "", file, "alice"));
        byte[] truncated = image("png");
        truncated = java.util.Arrays.copyOf(truncated, truncated.length - 1);
        final byte[] broken = truncated;
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () ->
                        ReferenceImages.read(
                                new MockMultipartFile("file", "broken.png", "image/png", broken)));
        byte[] bomb = image("png");
        ByteBuffer.wrap(bomb).order(ByteOrder.BIG_ENDIAN).putInt(16, 5000).putInt(20, 5000);
        CRC32 crc = new CRC32();
        crc.update(bomb, 12, 17);
        ByteBuffer.wrap(bomb).putInt(29, (int) crc.getValue());
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () ->
                        ReferenceImages.read(
                                new MockMultipartFile("file", "bomb.png", "image/png", bomb)));
        var large =
                new MockMultipartFile("file", "large.png", "image/png", image("png")) {
                    public long getSize() {
                        return ReferenceImages.MAX_BYTES + 1L;
                    }
                };
        var error =
                assertThrows(
                        org.springframework.web.server.ResponseStatusException.class,
                        () -> ReferenceImages.read(large));
        assertEquals(413, error.getStatusCode().value());
        assertEquals(0, db.queryForObject("SELECT COUNT(*) FROM asset_references", Integer.class));
    }

    @Test
    void notesAndDeclaredDimensionsAreValidatedAndOpeningsCannotBeApproved() {
        var bundle =
                contexts.create(
                        asset, version, 0, "NOTE", "侧壁说明", "用户观察，不是算法实测", List.of(), "alice");
        assertEquals(List.of(), firstRef(bundle).get("dimensions"));
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () ->
                        contexts.create(
                                asset,
                                version,
                                1,
                                "DIMENSION",
                                "尺寸",
                                "",
                                List.of(Map.of("label", "高度", "value", -1, "unit", "mm")),
                                "alice"));
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () -> contexts.create(asset, version, 1, "NOTE", "空说明", " ", List.of(), "alice"));
        contexts.update(asset, version, 1, tags("OPENING"), "保护开口", "alice");
        var plan = generateDraft();
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () ->
                        flow.approve(
                                plan.get("id").toString(),
                                true,
                                Map.of("boundaryLoopId", "B001"),
                                "alice"));
        assertEquals(
                0,
                db.queryForObject(
                        "SELECT COUNT(*) FROM task_runs WHERE task_type='REPAIR_MODEL'",
                        Integer.class));
    }

    @Test
    void contextChangeInvalidatesDraftAndConflictingUserDimensionsCannotExecute() {
        contexts.update(asset, version, 0, tags("REPAIR"), "先保留底座", "alice");
        var old = generateDraft();
        contexts.create(
                asset,
                version,
                1,
                "DIMENSION",
                "尺寸1",
                "",
                List.of(Map.of("label", "直径", "value", 10, "unit", "mm")),
                "alice");
        assertEquals("STALE", flow.plan(old.get("id").toString(), "alice").get("status"));
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () ->
                        flow.approve(
                                old.get("id").toString(),
                                true,
                                Map.of("boundaryLoopId", "B001"),
                                "alice"));
        contexts.create(
                asset,
                version,
                2,
                "DIMENSION",
                "尺寸2",
                "",
                List.of(Map.of("label", "直径", "value", 2, "unit", "cm")),
                "alice");
        var contradictory = generateDraft();
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () ->
                        flow.approve(
                                contradictory.get("id").toString(),
                                true,
                                Map.of("boundaryLoopId", "B001"),
                                "alice"));
    }

    @Test
    void pendingPlannerKeepsItsOldSnapshotAndCannotReactivateAChangedContext() throws Exception {
        var reference = firstRef(addImage(0));
        contexts.update(asset, version, 1, tags("REPAIR"), "原方案保护说明", "alice");
        var created = flow.createPlan(asset, "测试上下文快照", "alice");
        var task = tasks.claimPlan("planner");
        var payload = Values.object(task.get("payload"));
        var sentRef = Values.object(((List<?>) payload.get("references")).getFirst());
        assertFalse(Values.object(sentRef.get("file")).containsKey("contentUrl"));
        assertEquals(2, payload.get("contextRevision"));
        contexts.delete(asset, version, reference.get("id").toString(), 2, "alice");
        var original = flow.plan(created.get("id").toString(), "alice");
        assertEquals("STALE", original.get("status"));
        assertEquals(
                1,
                ((List<?>) Values.object(original.get("contextSnapshot")).get("references"))
                        .size());
        var draft =
                Map.of(
                        "assetVersionId",
                        version,
                        "strategy",
                        "planar_patch_v1",
                        "assumptions",
                        List.of("需人工确认"),
                        "requiresHumanConfirmation",
                        true,
                        "usesGPU",
                        false,
                        "candidateCount",
                        1,
                        "rationale",
                        "旧上下文结果",
                        "parameters",
                        Map.of("boundaryLoopId", "B001"));
        tasks.completePlan(
                task.get("id").toString(),
                task.get("leaseToken").toString(),
                Map.of(
                        "kind",
                        "AGENT_PLAN",
                        "status",
                        "DRAFT_REQUIRES_REVIEW",
                        "draft",
                        draft,
                        "evidenceSource",
                        "MESH_ANALYSIS",
                        "model",
                        "test",
                        "harnessVersion",
                        "0.2.3a3",
                        "observedToolNames",
                        List.of("get_asset_analysis", "get_repair_methods")));
        assertEquals("STALE", flow.plan(created.get("id").toString(), "alice").get("status"));
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () ->
                        flow.approve(
                                created.get("id").toString(),
                                true,
                                Map.of("boundaryLoopId", "B001"),
                                "alice"));
        String url = Values.object(reference.get("file")).get("contentUrl").toString();
        mvc.perform(get(url).with(user("viewer"))).andExpect(status().isOk());
        assertEquals(
                0, ((List<?>) contexts.bundle(asset, version, "alice").get("references")).size());
    }

    @Test
    void runningRepairAndArchiveRetainRemovedImageAndOriginalContext() throws Exception {
        var reference = firstRef(addImage(0));
        contexts.update(asset, version, 1, tags("REPAIR"), "冻结保护说明", "alice");
        var plan = generateDraft();
        var job =
                flow.approve(
                        plan.get("id").toString(), true, Map.of("boundaryLoopId", "B001"), "alice");
        contexts.update(asset, version, 2, tags("REPAIR"), "后来修改的说明", "alice");
        contexts.delete(asset, version, reference.get("id").toString(), 3, "alice");
        var task = tasks.claim("cpu", List.of("REPAIR_MODEL"));
        var payload = Values.object(task.get("payload"));
        assertEquals(job.get("id"), task.get("id"));
        assertEquals(2, payload.get("contextRevision"));
        assertEquals(
                "冻结保护说明", Values.object(payload.get("selectionContext")).get("protectionNote"));
        var quality =
                Map.of(
                        "requiresHumanReview",
                        true,
                        "hasGroundTruth",
                        false,
                        "checksPassed",
                        true,
                        "observedFacesPreserved",
                        true,
                        "observedVerticesMaxDeltaMm",
                        0,
                        "patchFaceCount",
                        1,
                        "checks",
                        List.of(
                                Map.of("id", "observed_geometry_preserved", "status", "PASS"),
                                Map.of("id", "boundary_reduced", "status", "PASS"),
                                Map.of("id", "nonmanifold_and_winding", "status", "PASS")));
        tasks.complete(
                task.get("id").toString(),
                task.get("leaseToken").toString(),
                Map.of(
                        "kind",
                        "MESH_REPAIR",
                        "assetVersionId",
                        version,
                        "quality",
                        quality,
                        "artifacts",
                        artifacts(task, "candidate", "patch", "preview", "report")));
        var result = Values.object(tasks.get(task.get("id").toString(), "alice").get("result"));
        var decision =
                flow.decide(
                        asset,
                        result.get("outputVersionId").toString(),
                        "ADOPT",
                        "查看冻结上下文后采用",
                        "reviewer");
        var manifest =
                Values.object(
                        flow.archive(decision.get("archiveId").toString(), "viewer")
                                .get("manifest"));
        var snapshot = Values.object(manifest.get("contextSnapshot"));
        assertEquals(2, snapshot.get("revision"));
        var historicalRef = Values.object(((List<?>) snapshot.get("references")).getFirst());
        assertEquals(reference.get("id"), historicalRef.get("id"));
        mvc.perform(
                        get(Values.object(historicalRef.get("file")).get("contentUrl").toString())
                                .with(user("viewer")))
                .andExpect(status().isOk())
                .andExpect(content().bytes(image("png")));
        var jobSnapshot =
                Values.object(
                        tasks.get(task.get("id").toString(), "viewer").get("contextSnapshot"));
        assertEquals(2, jobSnapshot.get("revision"));
        assertTrue(
                Values.object(
                                Values.object(((List<?>) jobSnapshot.get("references")).getFirst())
                                        .get("file"))
                        .containsKey("contentUrl"));
    }

    @Test
    void bundleReadsAndRevisionWritesAreCoherentUnderConcurrency() throws Exception {
        var ref =
                firstRef(
                        contexts.create(
                                asset, version, 0, "NOTE", "rev1", "一致性测试", List.of(), "alice"));
        String id = ref.get("id").toString();
        var pool = Executors.newFixedThreadPool(2);
        try {
            var writer =
                    pool.submit(
                            () -> {
                                for (int revision = 1; revision <= 30; revision++)
                                    contexts.edit(
                                            asset,
                                            version,
                                            id,
                                            revision,
                                            "rev" + (revision + 1),
                                            null,
                                            null,
                                            "alice");
                            });
            var reader =
                    pool.submit(
                            () -> {
                                for (int i = 0; i < 60; i++) {
                                    var bundle = contexts.bundle(asset, version, "viewer");
                                    assertEquals(
                                            "rev" + bundle.get("revision"),
                                            firstRef(bundle).get("title"));
                                }
                            });
            writer.get(20, TimeUnit.SECONDS);
            reader.get(20, TimeUnit.SECONDS);
        } finally {
            pool.shutdownNow();
            assertTrue(pool.awaitTermination(5, TimeUnit.SECONDS));
        }
    }

    @Test
    void legacyPlansExplicitlyReportMissingContextSnapshots() {
        var plan = generateDraft();
        String id = plan.get("id").toString();
        db.update(
                "UPDATE repair_plans SET selection_context_json=NULL,references_snapshot_json=NULL WHERE id=?",
                id);
        var legacy = flow.plan(id, "alice");
        assertTrue(legacy.containsKey("contextSnapshot"));
        assertNull(legacy.get("contextSnapshot"));
        var failure =
                assertThrows(
                        org.springframework.web.server.ResponseStatusException.class,
                        () -> flow.approve(id, true, Map.of("boundaryLoopId", "B001"), "alice"));
        assertEquals(409, failure.getStatusCode().value());
        assertEquals(
                0,
                db.queryForObject(
                        "SELECT COUNT(*) FROM task_runs WHERE task_type='REPAIR_MODEL'",
                        Integer.class));
    }
}
