package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.reform.platform.common.Values;
import com.reform.platform.modules.auth.service.Access;
import com.reform.platform.modules.reference.service.VersionContextService;
import com.reform.platform.modules.repair.service.WorkflowService;
import com.reform.platform.modules.task.service.TaskService;
import com.reform.platform.modules.template.service.RepairTemplateService;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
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
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

@SpringBootTest(classes = {AifixApplication.class, WorkflowIntegrationTest.Storage.class})
@AutoConfigureMockMvc
@ActiveProfiles("test")
class ProjectLifecycleIntegrationTest {
    static final String PROJECT = "lifecycle-project";
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;
    @Autowired WorkflowService flow;
    @Autowired TaskService tasks;
    @Autowired Access access;
    @Autowired VersionContextService contexts;
    @Autowired PlatformTransactionManager manager;
    @Autowired RepairTemplateService templates;
    String asset, version, file;

    @BeforeEach
    void setup() {
        TestFixtures.reset(db);
        db.update(
                "INSERT INTO projects(id,owner_username,name,description,created_at) VALUES(?,'alice','Lifecycle project','',CURRENT_TIMESTAMP)",
                PROJECT);
        for (String role : List.of("EDITOR", "REVIEWER", "VIEWER"))
            db.update(
                    "INSERT INTO project_members(project_id,username,member_role) VALUES(?,?,?)",
                    PROJECT,
                    role.toLowerCase(),
                    role);
        var uploaded = flow.upload(PROJECT, "Lifecycle model", "mm", "Y", model(), "alice");
        asset = uploaded.get("id").toString();
        file =
                db.queryForObject(
                        "SELECT id FROM asset_files WHERE asset_id=? AND file_role='source'",
                        String.class,
                        asset);
        var task = tasks.claim("cpu", List.of("ANALYZE_MODEL"));
        Map<String, Object> analysis = new LinkedHashMap<>();
        analysis.put("kind", "MESH_ANALYSIS");
        analysis.put("units", "mm");
        analysis.put("upAxis", "Y");
        analysis.put("vertexCount", 3);
        analysis.put("faceCount", 1);
        analysis.put("supportedStrategies", List.of("planar_patch_v1"));
        analysis.put("boundaryLoops", List.of(Map.of("id", "B001")));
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

    MockMultipartFile model() {
        return new MockMultipartFile(
                "file", "source.obj", "application/octet-stream", WorkflowIntegrationTest.OBJ);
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

    Map<String, Object> project() throws Exception {
        var result =
                mvc.perform(get("/api/v1/projects/" + PROJECT).with(user("alice")))
                        .andExpect(status().isOk())
                        .andReturn();
        return Values.object(Values.object(result.getResponse().getContentAsString()).get("data"));
    }

    void archive() throws Exception {
        mvc.perform(
                        post("/api/v1/projects/" + PROJECT + "/archive")
                                .with(user("alice"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"revision\":0,\"reason\":\"本轮验证完成\"}"))
                .andExpect(status().isOk());
    }

    void conflict(org.junit.jupiter.api.function.Executable action) {
        assertEquals(
                409, assertThrows(ResponseStatusException.class, action).getStatusCode().value());
    }

    Map<String, Object> plan() {
        var created = flow.createPlan(asset, "仅补B001，保留全部观测几何", "alice");
        var task = tasks.claimPlan("planner");
        var draft =
                Map.of(
                        "assetVersionId",
                        version,
                        "strategy",
                        "planar_patch_v1",
                        "parameters",
                        Map.of("boundaryLoopId", "B001"),
                        "requiresHumanConfirmation",
                        true,
                        "usesGPU",
                        false,
                        "candidateCount",
                        1,
                        "rationale",
                        "测试审批前提",
                        "assumptions",
                        List.of("人工确认局部平面"));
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

    Map<String, Object> candidate(Map<String, Object> plan) {
        flow.approve(plan.get("id").toString(), true, Map.of("boundaryLoopId", "B001"), "alice");
        var task = tasks.claim("cpu", List.of("REPAIR_MODEL"));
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
        return Values.object(tasks.get(task.get("id").toString(), "alice").get("result"));
    }

    @Test
    void lifecycleRevisionMetadataAndStatusFiltersArePersisted() throws Exception {
        var initial = project();
        assertEquals("ACTIVE", initial.get("status"));
        assertEquals(0, initial.get("revision"));
        archive();
        var archived = project();
        assertEquals("ARCHIVED", archived.get("status"));
        assertEquals(1, archived.get("revision"));
        assertEquals("alice", archived.get("archivedBy"));
        assertEquals("本轮验证完成", archived.get("archiveReason"));
        java.time.Instant.parse(archived.get("archivedAt").toString());
        mvc.perform(
                        get("/api/v1/projects")
                                .param("status", "ARCHIVED")
                                .param("q", "Lifecycle")
                                .with(user("viewer")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(1));
        mvc.perform(get("/api/v1/projects").param("status", "ACTIVE").with(user("viewer")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(0));
        mvc.perform(get("/api/v1/projects").with(user("viewer")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(1));
        mvc.perform(get("/api/v1/projects").param("status", "UNKNOWN").with(user("alice")))
                .andExpect(status().isBadRequest());
        mvc.perform(
                        post("/api/v1/projects/" + PROJECT + "/restore")
                                .with(user("admin"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"revision\":1}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("ACTIVE"))
                .andExpect(jsonPath("$.data.revision").value(2))
                .andExpect(jsonPath("$.data.archivedAt").isEmpty());
        flow.rename(asset, "restored", "editor");
        assertEquals("restored", flow.detail(asset, "viewer").get("name"));
        assertEquals(
                2,
                db.queryForObject(
                        "SELECT COUNT(*) FROM audit_events WHERE action_name IN ('PROJECT_ARCHIVED','PROJECT_RESTORED')",
                        Integer.class));
    }

    @Test
    void onlyCurrentOwnerAndAdministratorCanChangeLifecycle() throws Exception {
        String path = "/api/v1/projects/" + PROJECT + "/archive";
        mvc.perform(
                        post(path)
                                .with(user("alice"))
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"revision\":0}"))
                .andExpect(status().isForbidden());
        for (String role : List.of("editor", "reviewer", "viewer"))
            mvc.perform(
                            post(path)
                                    .with(user(role))
                                    .with(csrf())
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content("{\"revision\":0}"))
                    .andExpect(status().isForbidden());
        mvc.perform(
                        post(path)
                                .with(user("bob"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"revision\":0}"))
                .andExpect(status().isNotFound());
        mvc.perform(
                        post(path)
                                .with(user("admin"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"revision\":0}"))
                .andExpect(status().isOk());
        mvc.perform(
                        post("/api/v1/projects/" + PROJECT + "/restore")
                                .with(user("editor"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"revision\":1}"))
                .andExpect(status().isForbidden());
        assertEquals("ARCHIVED", project().get("status"));
    }

    @Test
    void staleFractionalMissingAndInvalidLifecycleRequestsCannotOverwriteState() throws Exception {
        String path = "/api/v1/projects/" + PROJECT + "/archive";
        for (String raw :
                List.of(
                        "{}",
                        "{\"revision\":0.0}",
                        "{\"revision\":0.5}",
                        "{\"revision\":true}",
                        "{\"revision\":\"0\"}",
                        "{\"revision\":-1}",
                        "{\"revision\":2147483647}"))
            mvc.perform(
                            post(path)
                                    .with(user("alice"))
                                    .with(csrf())
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(raw))
                    .andExpect(status().isBadRequest());
        mvc.perform(
                        post(path)
                                .with(user("alice"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        Values.encode(
                                                Map.of("revision", 0, "reason", "x".repeat(501)))))
                .andExpect(status().isBadRequest());
        mvc.perform(
                        patch("/api/v1/projects/" + PROJECT)
                                .with(user("alice"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"name\":\"Updated\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.revision").value(1));
        mvc.perform(
                        post(path)
                                .with(user("alice"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"revision\":0}"))
                .andExpect(status().isConflict());
        mvc.perform(
                        post(path)
                                .with(user("alice"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"revision\":1}"))
                .andExpect(status().isOk());
        mvc.perform(
                        post(path)
                                .with(user("alice"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"revision\":2}"))
                .andExpect(status().isConflict());
        mvc.perform(
                        post("/api/v1/projects/" + PROJECT + "/restore")
                                .with(user("alice"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"revision\":1}"))
                .andExpect(status().isConflict());
    }

    @Test
    void everyActiveTaskStateAndLegacyPayloadPreventArchiving() throws Exception {
        String id = tasks.create("alice", Map.of("projectId", PROJECT, "reason", "archive gate"));
        assertEquals(
                PROJECT,
                db.queryForObject("SELECT project_id FROM task_runs WHERE id=?", String.class, id));
        for (String state : List.of("QUEUED", "RUNNING", "CANCEL_REQUESTED")) {
            db.update("UPDATE task_runs SET status=? WHERE id=?", state, id);
            mvc.perform(
                            post("/api/v1/projects/" + PROJECT + "/archive")
                                    .with(user("alice"))
                                    .with(csrf())
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content("{\"revision\":0}"))
                    .andExpect(status().isConflict());
        }
        db.update("UPDATE task_runs SET project_id=NULL,status='QUEUED' WHERE id=?", id);
        mvc.perform(
                        post("/api/v1/projects/" + PROJECT + "/archive")
                                .with(user("alice"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"revision\":0}"))
                .andExpect(status().isConflict());
        db.update("UPDATE task_runs SET status='CANCELLED' WHERE id=?", id);
        archive();
        assertEquals("ARCHIVED", project().get("status"));
    }

    @Test
    void emptyAssetProjectWithActiveLegacyTaskCannotBeDeleted() throws Exception {
        db.update(
                "INSERT INTO projects(id,owner_username,name,description,created_at) VALUES('task-only','alice','Only tasks','',CURRENT_TIMESTAMP)");
        String id =
                tasks.createPlan(
                        "alice",
                        Map.of(
                                "projectId",
                                "task-only",
                                "assetVersionId",
                                "user-summary",
                                "goal",
                                "测试用户摘要",
                                "analysisSummary",
                                "未上传实际模型"));
        mvc.perform(delete("/api/v1/projects/task-only").with(user("alice")).with(csrf()))
                .andExpect(status().isConflict());
        db.update("UPDATE task_runs SET project_id=NULL WHERE id=?", id);
        mvc.perform(delete("/api/v1/projects/task-only").with(user("alice")).with(csrf()))
                .andExpect(status().isConflict());
        tasks.cancel(id, "alice");
        mvc.perform(delete("/api/v1/projects/task-only").with(user("alice")).with(csrf()))
                .andExpect(status().isNoContent());
    }

    @Test
    void archivedProjectsRejectAllBusinessWritePathsWhileReadsAndDownloadsRemainAvailable()
            throws Exception {
        var note =
                contexts.create(asset, version, 0, "NOTE", "保留的人工说明", "测试资料", List.of(), "alice");
        String ref =
                Values.object(((List<?>) note.get("references")).getFirst()).get("id").toString();
        var draft = plan();
        archive();
        conflict(() -> flow.upload(PROJECT, "blocked", "mm", "Y", model(), "alice"));
        conflict(() -> flow.uploadVersion(asset, "mm", "Y", model(), "editor"));
        conflict(() -> flow.rename(asset, "blocked", "alice"));
        conflict(() -> flow.deleteAsset(asset, "alice"));
        conflict(() -> flow.analyze(asset, "editor"));
        conflict(() -> flow.createPlan(asset, "blocked", "editor"));
        conflict(
                () ->
                        flow.approve(
                                draft.get("id").toString(),
                                true,
                                Map.of("boundaryLoopId", "B001"),
                                "editor"));
        conflict(() -> flow.decide(asset, "unrelated", "ADOPT", "blocked", "reviewer"));
        conflict(() -> contexts.update(asset, version, 1, List.of(), "blocked", "editor"));
        conflict(
                () ->
                        contexts.create(
                                asset, version, 1, "NOTE", "blocked", "blocked", List.of(),
                                "editor"));
        conflict(() -> contexts.edit(asset, version, ref, 1, "blocked", null, null, "editor"));
        conflict(() -> contexts.delete(asset, version, ref, 1, "editor"));
        conflict(() -> tasks.create("alice", Map.of("projectId", PROJECT)));
        conflict(
                () ->
                        tasks.createPlan(
                                "alice", Map.of("projectId", PROJECT, "assetVersionId", version)));
        mvc.perform(
                        patch("/api/v1/projects/" + PROJECT)
                                .with(user("alice"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"description\":\"blocked\"}"))
                .andExpect(status().isConflict());
        mvc.perform(delete("/api/v1/projects/" + PROJECT).with(user("alice")).with(csrf()))
                .andExpect(status().isConflict());
        assertEquals(true, contexts.bundle(asset, version, "alice").get("readOnly"));
        mvc.perform(get("/api/v1/assets/" + asset).with(user("viewer"))).andExpect(status().isOk());
        mvc.perform(get("/api/v1/files/" + file + "/content").with(user("viewer")))
                .andExpect(status().isOk())
                .andExpect(content().bytes(WorkflowIntegrationTest.OBJ));
        mvc.perform(get("/api/v1/plans/" + draft.get("id")).with(user("viewer")))
                .andExpect(status().isOk());
        mvc.perform(get("/api/v1/jobs").param("projectId", PROJECT).with(user("viewer")))
                .andExpect(status().isOk());
        assertEquals("Lifecycle model", flow.detail(asset, "viewer").get("name"));
        assertEquals(
                "保留的人工说明",
                Values.object(
                                ((List<?>)
                                                contexts.bundle(asset, version, "viewer")
                                                        .get("references"))
                                        .getFirst())
                        .get("title"));
    }

    @Test
    void projectArchivingDoesNotRewriteAdoptedCandidateOrArchive() throws Exception {
        var draft = plan();
        var candidate = candidate(draft);
        var decision =
                flow.decide(
                        asset,
                        candidate.get("outputVersionId").toString(),
                        "ADOPT",
                        "归档测试",
                        "reviewer");
        String archiveId = decision.get("archiveId").toString();
        String before = Values.encode(flow.archive(archiveId, "viewer"));
        archive();
        assertEquals(before, Values.encode(flow.archive(archiveId, "viewer")));
        mvc.perform(get("/api/v1/archives/" + archiveId + "/manifest").with(user("viewer")))
                .andExpect(status().isOk());
        assertEquals(1, db.queryForObject("SELECT COUNT(*) FROM archives", Integer.class));
    }

    @Test
    void archivedProjectAccessCanStillBeRevokedWithoutChangingItsContents() throws Exception {
        archive();
        mvc.perform(
                        put("/api/v1/projects/" + PROJECT + "/members/bob")
                                .with(user("alice"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"role\":\"VIEWER\"}"))
                .andExpect(status().isOk());
        mvc.perform(get("/api/v1/assets/" + asset).with(user("bob"))).andExpect(status().isOk());
        mvc.perform(
                        delete("/api/v1/projects/" + PROJECT + "/members/bob")
                                .with(user("alice"))
                                .with(csrf()))
                .andExpect(status().isNoContent());
        mvc.perform(get("/api/v1/assets/" + asset).with(user("bob")))
                .andExpect(status().isNotFound());
        assertEquals(1, project().get("revision"));
        assertEquals("ARCHIVED", project().get("status"));
    }

    @Test
    void projectWithTemplateHistoryCannotBeDeletedEvenAfterTemplateRemoval() throws Exception {
        db.update(
                "INSERT INTO projects(id,owner_username,name,description,created_at) VALUES('template-only','alice','Only templates','',CURRENT_TIMESTAMP)");
        var template =
                templates.create(
                        "template-only", Map.of("name", "应保留的配方历史", "goal", "保留模板来源"), "alice");
        mvc.perform(delete("/api/v1/projects/template-only").with(user("alice")).with(csrf()))
                .andExpect(status().isConflict());
        templates.delete("template-only", template.get("id").toString(), 1, "alice");
        mvc.perform(delete("/api/v1/projects/template-only").with(user("alice")).with(csrf()))
                .andExpect(status().isConflict());
        assertEquals(
                2,
                db.queryForObject(
                        "SELECT COUNT(*) FROM repair_template_revisions WHERE project_id='template-only'",
                        Integer.class));
        mvc.perform(
                        post("/api/v1/projects/template-only/archive")
                                .with(user("alice"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"revision\":0}"))
                .andExpect(status().isOk());
    }

    @Test
    void archiveAndTaskCreationSerializeOnTheProjectWithoutLeavingWorkInArchivedProject()
            throws Exception {
        var pool = Executors.newFixedThreadPool(2);
        var locked = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        try {
            var writer =
                    pool.submit(
                            () ->
                                    new TransactionTemplate(manager)
                                            .execute(
                                                    status -> {
                                                        access.edit(PROJECT, "editor");
                                                        locked.countDown();
                                                        try {
                                                            assertTrue(
                                                                    release.await(
                                                                            5, TimeUnit.SECONDS));
                                                        } catch (InterruptedException error) {
                                                            Thread.currentThread().interrupt();
                                                            throw new IllegalStateException(error);
                                                        }
                                                        return flow.analyze(asset, "editor");
                                                    }));
            assertTrue(locked.await(5, TimeUnit.SECONDS));
            var archiver =
                    pool.submit(
                            () ->
                                    mvc.perform(
                                                    post("/api/v1/projects/" + PROJECT + "/archive")
                                                            .with(user("alice"))
                                                            .with(csrf())
                                                            .contentType(MediaType.APPLICATION_JSON)
                                                            .content("{\"revision\":0}"))
                                            .andReturn()
                                            .getResponse()
                                            .getStatus());
            release.countDown();
            assertNotNull(writer.get(10, TimeUnit.SECONDS));
            assertEquals(409, archiver.get(10, TimeUnit.SECONDS));
            assertEquals("ACTIVE", project().get("status"));
            assertEquals(
                    1,
                    db.queryForObject(
                            "SELECT COUNT(*) FROM task_runs WHERE project_id=? AND status='QUEUED'",
                            Integer.class,
                            PROJECT));
        } finally {
            release.countDown();
            pool.shutdownNow();
            assertTrue(pool.awaitTermination(5, TimeUnit.SECONDS));
        }
    }

    @Test
    void aWaitingContentWriteRechecksMembershipAfterTheProjectLockIsReleased() throws Exception {
        var pool = Executors.newFixedThreadPool(2);
        var revoked = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        var attempted = new CountDownLatch(1);
        try {
            var owner =
                    pool.submit(
                            () ->
                                    new TransactionTemplate(manager)
                                            .execute(
                                                    status -> {
                                                        access.lockProject(PROJECT);
                                                        db.update(
                                                                "DELETE FROM project_members WHERE project_id=? AND username='editor'",
                                                                PROJECT);
                                                        revoked.countDown();
                                                        try {
                                                            assertTrue(
                                                                    release.await(
                                                                            5, TimeUnit.SECONDS));
                                                        } catch (InterruptedException error) {
                                                            Thread.currentThread().interrupt();
                                                            throw new IllegalStateException(error);
                                                        }
                                                        return true;
                                                    }));
            assertTrue(revoked.await(5, TimeUnit.SECONDS));
            var editor =
                    pool.submit(
                            () -> {
                                attempted.countDown();
                                try {
                                    flow.rename(asset, "must not change", "editor");
                                    return 200;
                                } catch (ResponseStatusException error) {
                                    return error.getStatusCode().value();
                                }
                            });
            assertTrue(attempted.await(5, TimeUnit.SECONDS));
            release.countDown();
            assertTrue(owner.get(10, TimeUnit.SECONDS));
            assertEquals(404, editor.get(10, TimeUnit.SECONDS));
            assertEquals("Lifecycle model", flow.detail(asset, "alice").get("name"));
        } finally {
            release.countDown();
            pool.shutdownNow();
            assertTrue(pool.awaitTermination(5, TimeUnit.SECONDS));
        }
    }
}
