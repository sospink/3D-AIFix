package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.reform.platform.common.Values;
import com.reform.platform.infrastructure.storage.ObjectStorageService;
import com.reform.platform.modules.asset.service.AssetQueryService;
import com.reform.platform.modules.repair.service.WorkflowService;
import com.reform.platform.modules.task.service.TaskService;
import java.net.URI;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest(classes = {AifixApplication.class, WorkflowIntegrationTest.Storage.class})
@AutoConfigureMockMvc
@ActiveProfiles("test")
class WorkflowIntegrationTest {
    @TestConfiguration
    static class Storage {
        @Bean
        @Primary
        ObjectStorageService memory() {
            return new ObjectStorageService() {
                final Map<String, byte[]> data = new ConcurrentHashMap<>();

                public String status() {
                    return "UP";
                }

                public URI presignUpload(String key) {
                    throw new UnsupportedOperationException();
                }

                public boolean probe() {
                    return true;
                }

                public void put(String key, byte[] bytes, String type) {
                    data.put(key, bytes.clone());
                }

                public byte[] get(String key) {
                    return data.get(key).clone();
                }

                public void delete(String key) {
                    data.remove(key);
                }
            };
        }
    }

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;
    @Autowired WorkflowService flow;
    @Autowired TaskService tasks;
    @Autowired AssetQueryService assetQueries;
    static final String WORKER = "Bearer test-worker-token-not-for-deployment-1234567890";
    static final byte[] OBJ =
            "v 0 0 0\nv 10 0 0\nv 0 10 0\nf 1 2 3\n".getBytes(StandardCharsets.UTF_8);
    static final byte[] GLB =
            ByteBuffer.allocate(24)
                    .order(ByteOrder.LITTLE_ENDIAN)
                    .putInt(0x46546C67)
                    .putInt(2)
                    .putInt(24)
                    .putInt(4)
                    .putInt(0x4E4F534A)
                    .put(new byte[] {'{', '}', ' ', ' '})
                    .array();

    @BeforeEach
    void setup() {
        TestFixtures.reset(db);
        db.update(
                "INSERT INTO projects(id,owner_username,name,description,created_at) VALUES('p','alice','Test project','',CURRENT_TIMESTAMP)");
        db.update(
                "INSERT INTO projects(id,owner_username,name,description,created_at) VALUES('other','bob','Other project','',CURRENT_TIMESTAMP)");
        for (String role : List.of("EDITOR", "REVIEWER", "VIEWER"))
            db.update(
                    "INSERT INTO project_members(project_id,username,member_role) VALUES('p',?,?)",
                    role.toLowerCase(),
                    role);
    }

    Map<String, Object> upload() {
        return flow.upload(
                "p",
                "测试模型",
                "mm",
                "Y",
                new MockMultipartFile("file", "source.obj", "application/octet-stream", OBJ),
                "alice");
    }

    Map<String, Object> claim() {
        return tasks.claim("cpu", List.of("ANALYZE_MODEL", "REPAIR_MODEL"));
    }

    Map<String, Object> analysis() {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("kind", "MESH_ANALYSIS");
        data.put("vertexCount", 3);
        data.put("faceCount", 1);
        data.put("units", "mm");
        data.put("upAxis", "Y");
        data.put(
                "boundaryLoops",
                List.of(
                        Map.of(
                                "id",
                                "B001",
                                "edgeCount",
                                3,
                                "points",
                                List.of(List.of(0, 0, 0)),
                                "vertexIndices",
                                List.of(0, 1, 2))));
        data.put("supportedStrategies", List.of("planar_patch_v1"));
        return data;
    }

    Map<String, Object> artifact(Map<String, Object> task, String role) {
        String extension = role.equals("preview") ? "glb" : role.equals("report") ? "json" : "obj";
        byte[] bytes =
                role.equals("preview")
                        ? GLB
                        : role.equals("report")
                                ? "{\"verified\":true}".getBytes(StandardCharsets.UTF_8)
                                : OBJ;
        return flow.artifact(
                task.get("id").toString(),
                task.get("leaseToken").toString(),
                role,
                new MockMultipartFile(
                        "file", role + "." + extension, "application/octet-stream", bytes));
    }

    Map<String, Object> artifacts(Map<String, Object> task, String... roles) {
        Map<String, Object> result = new LinkedHashMap<>();
        for (String role : roles) result.put(role, artifact(task, role).get("fileId"));
        return result;
    }

    Map<String, Object> finishAnalysis(Map<String, Object> asset) {
        var task = claim();
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("kind", "MESH_ANALYSIS");
        result.put("assetVersionId", taskPayload(task).get("assetVersionId"));
        result.put("analysis", analysis());
        result.put("artifacts", artifacts(task, "canonical", "preview", "report"));
        tasks.complete(task.get("id").toString(), task.get("leaseToken").toString(), result);
        return flow.detail(asset.get("id").toString(), "alice");
    }

    Map<String, Object> taskPayload(Map<String, Object> task) {
        return Values.object(task.get("payload"));
    }

    @Test
    void malformedArtifactIdentifiersAreClientErrorsAndDoNotCompleteTheTask() throws Exception {
        upload();
        var task = claim();
        for (Object malformed :
                java.util.Arrays.asList(
                        17, List.of("not-a-file"), Map.of("id", "not-a-file"), null)) {
            var output = new LinkedHashMap<String, Object>();
            output.put("canonical", malformed);
            output.put("preview", "not-a-file");
            output.put("report", "not-a-file");
            var result = new LinkedHashMap<String, Object>();
            result.put("kind", "MESH_ANALYSIS");
            result.put("assetVersionId", taskPayload(task).get("assetVersionId"));
            result.put("analysis", analysis());
            result.put("artifacts", output);
            mvc.perform(
                            post("/internal/worker/tasks/" + task.get("id") + "/complete")
                                    .header("Authorization", WORKER)
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(
                                            Values.encode(
                                                    Map.of(
                                                            "leaseToken",
                                                            task.get("leaseToken"),
                                                            "result",
                                                            result))))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.message").value("产物不属于当前任务租约"));
        }
        assertEquals(
                "RUNNING",
                db.queryForObject(
                        "SELECT status FROM task_runs WHERE id=?", String.class, task.get("id")));
        assertEquals(1, db.queryForObject("SELECT COUNT(*) FROM asset_versions", Integer.class));
    }

    Map<String, Object> draft(String version) {
        return Map.of(
                "assetVersionId",
                version,
                "strategy",
                "planar_patch_v1",
                "assumptions",
                List.of("近似平面边界，需人工确认"),
                "requiresHumanConfirmation",
                true,
                "usesGPU",
                false,
                "candidateCount",
                1,
                "rationale",
                "测试规划结果",
                "parameters",
                Map.of("boundaryLoopId", "B001"));
    }

    Map<String, Object> createDraft(Map<String, Object> asset) {
        var created = flow.createPlan(asset.get("id").toString(), "补齐缺损，保留已有区域", "alice");
        var task = tasks.claimPlan("planner");
        var payload = taskPayload(task);
        assertEquals("MESH_ANALYSIS", payload.get("evidenceSource"));
        var actualAnalysis = Values.object(payload.get("analysis"));
        var loop = Values.object(((List<?>) actualAnalysis.get("boundaryLoops")).getFirst());
        assertFalse(loop.containsKey("points"));
        assertFalse(loop.containsKey("vertexIndices"));
        tasks.completePlan(
                task.get("id").toString(),
                task.get("leaseToken").toString(),
                Map.of(
                        "kind",
                        "AGENT_PLAN",
                        "status",
                        "DRAFT_REQUIRES_REVIEW",
                        "draft",
                        draft(payload.get("assetVersionId").toString()),
                        "evidenceSource",
                        "MESH_ANALYSIS",
                        "model",
                        "test-model",
                        "harnessVersion",
                        "0.2.3a3",
                        "observedToolNames",
                        List.of("get_asset_analysis", "get_repair_methods")));
        return flow.plan(created.get("id").toString(), "alice");
    }

    Map<String, Object> quality() {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("requiresHumanReview", true);
        result.put("hasGroundTruth", false);
        result.put("checksPassed", true);
        result.put("observedFacesPreserved", true);
        result.put("observedVerticesMaxDeltaMm", 0);
        result.put("patchFaceCount", 1);
        result.put(
                "checks",
                List.of(
                        Map.of("id", "shape_accuracy", "status", "NOT_EVALUATED"),
                        Map.of("id", "nonmanifold_and_winding", "status", "PASS"),
                        Map.of("id", "observed_geometry_preserved", "status", "PASS"),
                        Map.of("id", "boundary_reduced", "status", "PASS")));
        return result;
    }

    Map<String, Object> finishRepair(Map<String, Object> plan, Map<String, Object> quality) {
        flow.approve(plan.get("id").toString(), true, Map.of("boundaryLoopId", "B001"), "alice");
        var task = claim();
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("kind", "MESH_REPAIR");
        result.put("assetVersionId", taskPayload(task).get("assetVersionId"));
        result.put("quality", quality);
        result.put("artifacts", artifacts(task, "candidate", "patch", "preview", "report"));
        tasks.complete(task.get("id").toString(), task.get("leaseToken").toString(), result);
        return Values.object(tasks.get(task.get("id").toString(), "alice").get("result"));
    }

    @Test
    void uploadPersistsImmutableSourceAndRequiresActualProjectEditRights() throws Exception {
        mvc.perform(
                        multipart("/api/v1/assets")
                                .file(
                                        new MockMultipartFile(
                                                "file",
                                                "model.obj",
                                                "application/octet-stream",
                                                OBJ))
                                .param("projectId", "p")
                                .param("name", "readonly")
                                .param("units", "mm")
                                .param("upAxis", "Y")
                                .with(user("viewer"))
                                .with(csrf()))
                .andExpect(status().isForbidden());
        var uploaded = upload();
        var source = Values.object(((List<?>) uploaded.get("versions")).getFirst());
        var file = Values.object(((List<?>) source.get("files")).getFirst());
        assertArrayEquals(OBJ, flow.download(file.get("id").toString(), "viewer").bytes());
        mvc.perform(get(file.get("contentUrl").toString()).with(user("bob")))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/assets?projectId=p&q=测试&page=1").with(user("viewer")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(1));
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () ->
                        flow.upload(
                                "p",
                                "bad",
                                "mm",
                                "Y",
                                new MockMultipartFile(
                                        "file",
                                        "fake.obj",
                                        "application/octet-stream",
                                        "not a model".getBytes()),
                                "alice"));
        assertEquals(1, db.queryForObject("SELECT COUNT(*) FROM assets", Integer.class));
    }

    @Test
    void analysisArtifactsAreLeaseBoundAndResultPublishesCanonicalWithoutChangingSource()
            throws Exception {
        var uploaded = upload();
        var sourceVersion = Values.object(((List<?>) uploaded.get("versions")).getFirst());
        var sourceFile = Values.object(((List<?>) sourceVersion.get("files")).getFirst());
        var task = claim();
        mvc.perform(
                        get("/internal/worker/tasks/" + task.get("id") + "/input")
                                .header("Authorization", WORKER)
                                .header("X-Task-Lease", "wrong"))
                .andExpect(status().isConflict());
        mvc.perform(
                        get("/internal/worker/tasks/" + task.get("id") + "/input")
                                .header("Authorization", WORKER)
                                .header("X-Task-Lease", task.get("leaseToken")))
                .andExpect(status().isOk())
                .andExpect(content().bytes(OBJ));
        var output = artifacts(task, "canonical", "preview", "report");
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () -> artifact(task, "canonical"));
        tasks.complete(
                task.get("id").toString(),
                task.get("leaseToken").toString(),
                Map.of(
                        "kind",
                        "MESH_ANALYSIS",
                        "assetVersionId",
                        sourceVersion.get("id"),
                        "analysis",
                        analysis(),
                        "artifacts",
                        output));
        var detail = flow.detail(uploaded.get("id").toString(), "viewer");
        assertNotEquals(sourceVersion.get("id"), detail.get("currentVersionId"));
        var canonical = Values.object(((List<?>) detail.get("versions")).get(1));
        assertEquals("CANONICAL", canonical.get("kind"));
        assertEquals(
                canonical.get("id"),
                Values.object(canonical.get("analysis")).get("assetVersionId"));
        assertArrayEquals(OBJ, flow.download(sourceFile.get("id").toString(), "alice").bytes());
        assertEquals(
                sourceFile.get("sha256"),
                Values.object(
                                ((List<?>)
                                                Values.object(
                                                                ((List<?>) detail.get("versions"))
                                                                        .getFirst())
                                                        .get("files"))
                                        .getFirst())
                        .get("sha256"));
    }

    @Test
    void texturedCanonicalGlbRetainsItsFormatAndUsesGltfCoordinatesForExecution() {
        var uploaded = upload();
        var task = claim();
        var canonical =
                flow.artifact(
                        task.get("id").toString(),
                        task.get("leaseToken").toString(),
                        "canonical",
                        new MockMultipartFile("file", "canonical.glb", "model/gltf-binary", GLB));
        var output = artifacts(task, "preview", "report");
        output.put("canonical", canonical.get("fileId"));
        tasks.complete(
                task.get("id").toString(),
                task.get("leaseToken").toString(),
                Map.of(
                        "kind",
                        "MESH_ANALYSIS",
                        "assetVersionId",
                        uploaded.get("currentVersionId"),
                        "analysis",
                        analysis(),
                        "artifacts",
                        output));
        var detail = flow.detail(uploaded.get("id").toString(), "alice");
        var payload = assetQueries.inputPayload(detail.get("currentVersionId").toString());
        assertEquals("glb", payload.get("inputFormat"));
        assertEquals("m", payload.get("units"));
        assertEquals("Y", payload.get("upAxis"));
        assertEquals(canonical.get("fileId"), payload.get("inputFileId"));
    }

    @Test
    void cancelledOrForeignArtifactsCannotBePublished() {
        var first = upload();
        var firstTask = claim();
        var firstFiles = artifacts(firstTask, "canonical", "preview", "report");
        tasks.cancel(firstTask.get("id").toString(), "alice");
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () ->
                        tasks.complete(
                                firstTask.get("id").toString(),
                                firstTask.get("leaseToken").toString(),
                                Map.of(
                                        "kind",
                                        "MESH_ANALYSIS",
                                        "assetVersionId",
                                        first.get("currentVersionId"),
                                        "analysis",
                                        analysis(),
                                        "artifacts",
                                        firstFiles)));
        var second = upload();
        var secondTask = claim();
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () ->
                        tasks.complete(
                                secondTask.get("id").toString(),
                                secondTask.get("leaseToken").toString(),
                                Map.of(
                                        "kind",
                                        "MESH_ANALYSIS",
                                        "assetVersionId",
                                        second.get("currentVersionId"),
                                        "analysis",
                                        analysis(),
                                        "artifacts",
                                        firstFiles)));
        assertEquals(
                0,
                db.queryForObject(
                        "SELECT COUNT(*) FROM asset_versions WHERE kind='CANONICAL'",
                        Integer.class));
        assertEquals(
                0,
                db.queryForObject(
                        "SELECT COUNT(*) FROM asset_files WHERE task_id IS NOT NULL AND published=true",
                        Integer.class));
    }

    @Test
    void planApprovalIsExplicitRoleScopedAndIdempotent() {
        var asset = finishAnalysis(upload());
        var plan = createDraft(asset);
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () ->
                        flow.approve(
                                plan.get("id").toString(),
                                false,
                                Map.of("boundaryLoopId", "B001"),
                                "alice"));
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () ->
                        flow.approve(
                                plan.get("id").toString(),
                                true,
                                Map.of("boundaryLoopId", "B001"),
                                "reviewer"));
        var first =
                flow.approve(
                        plan.get("id").toString(),
                        true,
                        Map.of("boundaryLoopId", "B001"),
                        "editor");
        var repeat =
                flow.approve(
                        plan.get("id").toString(),
                        true,
                        Map.of("boundaryLoopId", "B001"),
                        "editor");
        assertEquals(first.get("id"), repeat.get("id"));
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () ->
                        flow.approve(
                                plan.get("id").toString(),
                                true,
                                Map.of("boundaryLoopId", "other"),
                                "editor"));
        assertEquals(
                1,
                db.queryForObject(
                        "SELECT COUNT(*) FROM task_runs WHERE task_type='REPAIR_MODEL'",
                        Integer.class));
    }

    @Test
    void staleInputAndManualReviewPlansDoNotExecute() {
        var asset = finishAnalysis(upload());
        var plan = createDraft(asset);
        var changed = new LinkedHashMap<>(draft(asset.get("currentVersionId").toString()));
        changed.put("strategy", "manual_review");
        db.update(
                "UPDATE repair_plans SET draft_json=? WHERE id=?",
                Values.encode(changed),
                plan.get("id"));
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () -> flow.approve(plan.get("id").toString(), true, Map.of(), "alice"));
        db.update(
                "UPDATE repair_plans SET draft_json=? WHERE id=?",
                Values.encode(draft(asset.get("currentVersionId").toString())),
                plan.get("id"));
        flow.uploadVersion(
                asset.get("id").toString(),
                "cm",
                "Z",
                new MockMultipartFile("file", "new.obj", "application/octet-stream", OBJ),
                "alice");
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () ->
                        flow.approve(
                                plan.get("id").toString(),
                                true,
                                Map.of("boundaryLoopId", "B001"),
                                "alice"));
    }

    @Test
    void adoptionRequiresReviewerAndPassingChecksThenArchivesSourceAndCandidate() throws Exception {
        var asset = finishAnalysis(upload());
        var plan = createDraft(asset);
        var result = finishRepair(plan, quality());
        String candidate = result.get("outputVersionId").toString();
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () ->
                        flow.decide(
                                asset.get("id").toString(), candidate, "ADOPT", "尝试越权", "editor"));
        var decision =
                flow.decide(
                        asset.get("id").toString(), candidate, "ADOPT", "检查通过，人工采用", "reviewer");
        var archive = flow.archive(decision.get("archiveId").toString(), "viewer");
        var manifest = Values.object(archive.get("manifest"));
        assertEquals("SOURCE", Values.object(manifest.get("source")).get("kind"));
        assertEquals(
                "test-model",
                Values.object(Values.object(manifest.get("planningExecution")).get("result"))
                        .get("model"));
        assertEquals("mm", Values.object(manifest.get("source")).get("sourceUnits"));
        assertTrue(manifest.containsKey("ancestry"));
        assertFalse(Values.encode(manifest).contains("object_key"));
        assertFalse(Values.encode(manifest).contains("lease_token"));
        assertFalse(Values.encode(manifest).contains("leaseToken"));
        mvc.perform(
                        get("/api/v1/archives/" + decision.get("archiveId") + "/manifest")
                                .with(user("viewer")))
                .andExpect(status().isOk())
                .andExpect(content().contentType(MediaType.APPLICATION_JSON));
        String archiveJson =
                mvc.perform(
                                get("/api/v1/archives/" + decision.get("archiveId"))
                                        .with(user("viewer")))
                        .andExpect(status().isOk())
                        .andReturn()
                        .getResponse()
                        .getContentAsString();
        String auditJson =
                mvc.perform(
                                get("/api/v1/audit")
                                        .param("projectId", "p")
                                        .param("q", candidate)
                                        .with(user("viewer")))
                        .andExpect(status().isOk())
                        .andReturn()
                        .getResponse()
                        .getContentAsString();
        var archivedAt =
                java.time.Instant.parse(
                        Values.JSON.readTree(archiveJson).get("data").get("createdAt").asText());
        java.time.Instant decidedAt = null;
        for (var event : Values.JSON.readTree(auditJson).get("data").get("items"))
            if (event.get("actionName").asText().equals("CANDIDATE_ADOPT"))
                decidedAt = java.time.Instant.parse(event.get("createdAt").asText());
        assertNotNull(decidedAt);
        assertTrue(
                Math.abs(java.time.Duration.between(archivedAt, decidedAt).toMillis()) < 1000,
                "One adoption must use consistent UTC instants in archive and audit DTOs");
        mvc.perform(get("/api/v1/archives/" + decision.get("archiveId")).with(user("bob")))
                .andExpect(status().isNotFound());
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () -> flow.decide(asset.get("id").toString(), candidate, "ADOPT", "重复采用", "alice"));
    }

    @Test
    void failedQualityCanBeRejectedButCannotBeAdopted() {
        var asset = finishAnalysis(upload());
        var plan = createDraft(asset);
        var quality = quality();
        quality.put("checksPassed", false);
        var result = finishRepair(plan, quality);
        String candidate = result.get("outputVersionId").toString();
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () ->
                        flow.decide(
                                asset.get("id").toString(),
                                candidate,
                                "ADOPT",
                                "质量失败不应采用",
                                "reviewer"));
        flow.decide(asset.get("id").toString(), candidate, "REJECT", "关键检查未通过", "reviewer");
        assertEquals(0, db.queryForObject("SELECT COUNT(*) FROM archives", Integer.class));
    }

    @Test
    void removedTaskCreatorLosesBothListAndDetailAccess() {
        var asset = upload();
        String task =
                db.queryForObject(
                        "SELECT id FROM task_runs WHERE asset_id=?", String.class, asset.get("id"));
        db.update("UPDATE task_runs SET owner_username='editor' WHERE id=?", task);
        assertEquals(1L, tasks.list("editor", null, null, "", 1, 20).get("total"));
        assertEquals(task, tasks.get(task, "editor").get("id"));
        db.update("DELETE FROM project_members WHERE project_id='p' AND username='editor'");
        assertEquals(0L, tasks.list("editor", null, null, "", 1, 20).get("total"));
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () -> tasks.get(task, "editor"));
        db.update("UPDATE projects SET deleted=true WHERE id='p'");
        assertEquals(0L, tasks.list("admin", null, null, "", 1, 20).get("total"));
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () -> tasks.get(task, "admin"));
    }

    @Test
    void repairReadinessDependsOnLiveWorkerAndStorageRatherThanFixedSuccess() throws Exception {
        mvc.perform(get("/api/v1/system/status"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.mode").value("PILOT"))
                .andExpect(jsonPath("$.data.repairAvailable").value(false));
        tasks.workerSeen("cpu-ready", List.of("SYSTEM_PROBE", "ANALYZE_MODEL", "REPAIR_MODEL"));
        mvc.perform(get("/api/v1/system/status"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.repairAvailable").value(true));
        db.update(
                "UPDATE worker_nodes SET last_seen=? WHERE worker_id='cpu-ready'",
                java.sql.Timestamp.from(java.time.Instant.now().minusSeconds(31)));
        mvc.perform(get("/api/v1/system/status"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.repairAvailable").value(false));
    }

    Map<String, Object> mirrorParameters(String source) {
        return Map.of(
                "symmetryPlane",
                Map.of("normal", List.of(1, 0, 0), "offsetMm", 0, "source", source));
    }

    void replacePlanAndAnalysis(
            Map<String, Object> asset,
            Map<String, Object> plan,
            String strategy,
            Map<String, Object> analysis) {
        var changed = new LinkedHashMap<>(draft(asset.get("currentVersionId").toString()));
        changed.put("strategy", strategy);
        changed.put("parameters", Map.of());
        db.update(
                "UPDATE repair_plans SET draft_json=? WHERE id=?",
                Values.encode(changed),
                plan.get("id"));
        db.update(
                "UPDATE asset_versions SET analysis_json=? WHERE id=?",
                Values.encode(analysis),
                asset.get("currentVersionId"));
    }

    @Test
    void mirrorIsOnlyAConditionalCandidateUntilTheHumanConfirmsItsPlane() {
        var asset = finishAnalysis(upload());
        var plan = createDraft(asset);
        var analysis = analysis();
        analysis.put("supportedStrategies", List.of());
        analysis.put("conditionalStrategies", List.of("mirror_patch_v1"));
        analysis.put(
                "boundaryLoops",
                List.of(
                        Map.of(
                                "id",
                                "B001",
                                "methodEligibility",
                                Map.of(
                                        "mirror_patch_v1",
                                        Map.of("eligible", false, "requiresUserPrior", true)))));
        replacePlanAndAnalysis(asset, plan, "mirror_patch_v1", analysis);
        String planId = plan.get("id").toString();
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () -> flow.approve(planId, false, mirrorParameters("user_confirmed"), "alice"));
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () -> flow.approve(planId, true, Map.of(), "alice"));
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () ->
                        flow.approve(
                                planId,
                                true,
                                mirrorParameters("fit_requires_confirmation"),
                                "alice"));
        var job = flow.approve(planId, true, mirrorParameters("user_confirmed"), "alice");
        var task = claim();
        assertEquals(job.get("id"), task.get("id"));
        assertEquals("mirror_patch_v1", taskPayload(task).get("strategy"));
        assertEquals(
                "user_confirmed",
                Values.object(
                                Values.object(taskPayload(task).get("parameters"))
                                        .get("symmetryPlane"))
                        .get("source"));
    }

    @Test
    void mirrorCannotBorrowAutomaticSupportOrHideAdditionalBoundaries() {
        var asset = finishAnalysis(upload());
        var plan = createDraft(asset);
        var analysis = analysis();
        analysis.put("supportedStrategies", List.of("mirror_patch_v1"));
        analysis.put("conditionalStrategies", List.of());
        replacePlanAndAnalysis(asset, plan, "mirror_patch_v1", analysis);
        String planId = plan.get("id").toString();
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () -> flow.approve(planId, true, mirrorParameters("user_confirmed"), "alice"));
        analysis.put("conditionalStrategies", List.of("mirror_patch_v1"));
        analysis.put("boundaryLoops", List.of(Map.of("id", "B001"), Map.of("id", "B002")));
        replacePlanAndAnalysis(asset, plan, "mirror_patch_v1", analysis);
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () -> flow.approve(planId, true, mirrorParameters("user_confirmed"), "alice"));
        assertEquals(
                0,
                db.queryForObject(
                        "SELECT COUNT(*) FROM task_runs WHERE task_type='REPAIR_MODEL'",
                        Integer.class));
    }

    @Test
    void selectedBoundaryMustPassTheActualMethodFitEvenWhenAnotherBoundarySupportsIt() {
        var asset = finishAnalysis(upload());
        var plan = createDraft(asset);
        var analysis = analysis();
        analysis.put(
                "boundaryLoops",
                List.of(
                        Map.of(
                                "id",
                                "B001",
                                "methodEligibility",
                                Map.of(
                                        "planar_patch_v1",
                                        Map.of(
                                                "eligible",
                                                false,
                                                "reasonCode",
                                                "NON_PLANAR_BOUNDARY"))),
                        Map.of(
                                "id",
                                "B002",
                                "methodEligibility",
                                Map.of("planar_patch_v1", Map.of("eligible", true)))));
        replacePlanAndAnalysis(asset, plan, "planar_patch_v1", analysis);
        String planId = plan.get("id").toString();
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () -> flow.approve(planId, true, Map.of("boundaryLoopId", "B001"), "alice"));
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () -> flow.approve(planId, true, Map.of(), "alice"));
        var job = flow.approve(planId, true, Map.of("boundaryLoopId", "B002"), "alice");
        assertEquals("QUEUED", job.get("status"));
    }
}
