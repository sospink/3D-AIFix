package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.reform.platform.common.Values;
import com.reform.platform.modules.asset.dto.WorkingVersionRequest;
import com.reform.platform.modules.asset.service.AssetCatalogService;
import com.reform.platform.modules.asset.service.AssetQueryService;
import com.reform.platform.modules.asset.service.ModelFiles;
import com.reform.platform.modules.asset.service.WorkingVersionService;
import com.reform.platform.modules.project.service.DownloadPolicyService;
import com.reform.platform.modules.repair.service.WorkflowService;
import com.reform.platform.modules.task.service.TaskService;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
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
import org.springframework.web.server.ResponseStatusException;

@SpringBootTest(classes = {AifixApplication.class, WorkflowIntegrationTest.Storage.class})
@AutoConfigureMockMvc
@ActiveProfiles("test")
class WorkingVersionIntegrationTest {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;
    @Autowired WorkflowService flow;
    @Autowired TaskService tasks;
    @Autowired AssetQueryService queries;
    @Autowired AssetCatalogService catalog;
    @Autowired WorkingVersionService working;
    @Autowired DownloadPolicyService downloads;
    String asset, source, canonical;

    @BeforeEach
    void setup() {
        TestFixtures.reset(db);
        db.update(
                "INSERT INTO projects(id,owner_username,name,description,created_at) VALUES('p','alice','P1 project','',CURRENT_TIMESTAMP)");
        db.update(
                "INSERT INTO projects(id,owner_username,name,description,created_at) VALUES('other','bob','Other','',CURRENT_TIMESTAMP)");
        for (String role : List.of("EDITOR", "REVIEWER", "VIEWER"))
            db.update(
                    "INSERT INTO project_members(project_id,username,member_role) VALUES('p',?,?)",
                    role.toLowerCase(),
                    role);
        var upload =
                flow.upload(
                        "p",
                        "Original model",
                        "cm",
                        "Z",
                        new MockMultipartFile(
                                "file",
                                "source.obj",
                                "application/octet-stream",
                                WorkflowIntegrationTest.OBJ),
                        "alice");
        asset = upload.get("id").toString();
        source = upload.get("currentVersionId").toString();
        canonical = finishAnalysis();
    }

    Map<String, Object> request(String version, String operation) {
        return new LinkedHashMap<>(
                Map.of(
                        "sourceVersionId",
                        version,
                        "expectedCurrentVersionId",
                        canonical,
                        "operation",
                        operation,
                        "requestId",
                        UUID.randomUUID().toString()));
    }

    String finishAnalysis() {
        var job = tasks.claim("p1-cpu", List.of("ANALYZE_MODEL"));
        assertNotNull(job);
        Map<String, Object> artifacts = new LinkedHashMap<>();
        for (String role : List.of("canonical", "preview", "report")) {
            String format = role.equals("preview") ? "glb" : role.equals("report") ? "json" : "obj";
            byte[] data =
                    role.equals("preview")
                            ? WorkflowIntegrationTest.GLB
                            : role.equals("report")
                                    ? "{}".getBytes(StandardCharsets.UTF_8)
                                    : WorkflowIntegrationTest.OBJ;
            artifacts.put(
                    role,
                    flow.artifact(
                                    job.get("id").toString(),
                                    job.get("leaseToken").toString(),
                                    role,
                                    new MockMultipartFile(
                                            "file",
                                            role + "." + format,
                                            "application/octet-stream",
                                            data))
                            .get("fileId"));
        }
        tasks.complete(
                job.get("id").toString(),
                job.get("leaseToken").toString(),
                Map.of(
                        "kind",
                        "MESH_ANALYSIS",
                        "assetVersionId",
                        job.get("inputVersionId") == null
                                ? Values.object(job.get("payload")).get("assetVersionId")
                                : job.get("inputVersionId"),
                        "analysis",
                        Map.of(
                                "kind",
                                "MESH_ANALYSIS",
                                "units",
                                "mm",
                                "upAxis",
                                "Y",
                                "vertexCount",
                                3,
                                "faceCount",
                                1,
                                "bounds",
                                Map.of("dimensions", List.of(10, 20, 30))),
                        "artifacts",
                        artifacts));
        return flow.detail(asset, "alice").get("currentVersionId").toString();
    }

    void rejectStatus(int status, Runnable action) {
        assertEquals(
                status,
                assertThrows(ResponseStatusException.class, action::run).getStatusCode().value());
    }

    @Test
    void restoresSourceWithOriginalCoordinatesAndImmutableLineageAndIsIdempotent() {
        String sourceFile =
                db.queryForObject(
                        "SELECT id FROM asset_files WHERE version_id=? AND file_role='source'",
                        String.class,
                        source);
        byte[] before = flow.download(sourceFile, "alice").bytes();
        var body = request(source, "RESTORE_INPUT");
        var created = working.create(asset, WorkingVersionRequest.parse(body), "editor");
        assertNotEquals(canonical, created.id());
        assertEquals(created.id(), flow.detail(asset, "alice").get("currentVersionId"));
        var payload = queries.inputPayload(created.id());
        assertEquals("cm", payload.get("units"));
        assertEquals("Z", payload.get("upAxis"));
        assertEquals("obj", payload.get("inputFormat"));
        assertEquals("CANONICAL", queries.versionRow(created.id()).get("kind"));
        assertEquals(source, queries.versionRow(created.id()).get("source_version_id"));
        var repeated = working.create(asset, WorkingVersionRequest.parse(body), "editor");
        assertEquals(created, repeated);
        assertEquals(2, db.queryForObject("SELECT COUNT(*) FROM task_runs", Integer.class));
        var changed = new LinkedHashMap<>(body);
        changed.put("operation", "PREPROCESS");
        changed.put("preprocessing", Map.of("repairWinding", true));
        rejectStatus(
                409, () -> working.create(asset, WorkingVersionRequest.parse(changed), "editor"));
        String published = finishAnalysis();
        assertEquals(created.id(), queries.versionRow(published).get("source_version_id"));
        assertArrayEquals(before, flow.download(sourceFile, "alice").bytes());
        assertNotNull(queries.versionRow(canonical).get("analysis_json"));
    }

    @Test
    void preprocessingIsExplicitBoundedAndStoredOnlyOnItsAnalysisTask() {
        var body = request(canonical, "PREPROCESS");
        body.put(
                "preprocessing",
                Map.of(
                        "keepLargestComponent",
                        true,
                        "smoothingIterations",
                        2,
                        "smoothingLambda",
                        .2,
                        "targetFaces",
                        40));
        var created = working.create(asset, WorkingVersionRequest.parse(body), "editor");
        var payload =
                Values.object(
                        db.queryForObject(
                                "SELECT payload FROM task_runs WHERE id=?",
                                String.class,
                                created.taskId()));
        var preprocessing = Values.object(payload.get("preprocessing"));
        assertEquals(true, preprocessing.get("keepLargestComponent"));
        assertEquals(2, preprocessing.get("smoothingIterations"));
        assertEquals(40, preprocessing.get("targetFaces"));
        assertEquals(canonical, payload.get("derivedFromVersionId"));
        assertEquals("PREPROCESS", payload.get("workingOperation"));
        assertEquals("mm", payload.get("units"));
        assertEquals("Y", payload.get("upAxis"));
    }

    @Test
    void acceptedCandidateCanContinueWithoutChangingItsFrozenArchive() {
        String candidate = UUID.randomUUID().toString();
        Map<String, Object> quality =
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
        db.update(
                "INSERT INTO asset_versions(id,asset_id,kind,source_version_id,status,quality_json,created_at) VALUES(?,?,'CANDIDATE',?,'READY',?,CURRENT_TIMESTAMP)",
                candidate,
                asset,
                canonical,
                Values.encode(quality));
        db.update(
                "INSERT INTO asset_files(id,asset_id,version_id,file_role,original_name,format_name,byte_size,sha256,object_key,published,created_at) "
                        + "SELECT ?,asset_id,?,'preview','candidate.glb','glb',byte_size,sha256,object_key,true,CURRENT_TIMESTAMP FROM asset_files WHERE version_id=? AND file_role='preview'",
                UUID.randomUUID().toString(),
                candidate,
                canonical);
        var badQuality = new LinkedHashMap<>(quality);
        badQuality.put("checksPassed", false);
        db.update(
                "UPDATE asset_versions SET quality_json=? WHERE id=?",
                Values.encode(badQuality),
                candidate);
        rejectStatus(
                409,
                () ->
                        working.create(
                                asset,
                                WorkingVersionRequest.parse(request(candidate, "CONTINUE_REPAIR")),
                                "editor"));
        db.update(
                "UPDATE asset_versions SET quality_json=?,status='REJECTED' WHERE id=?",
                Values.encode(quality),
                candidate);
        rejectStatus(
                409,
                () ->
                        working.create(
                                asset,
                                WorkingVersionRequest.parse(request(candidate, "CONTINUE_REPAIR")),
                                "editor"));
        db.update("UPDATE asset_versions SET status='READY' WHERE id=?", candidate);
        var adopted = flow.decide(asset, candidate, "ADOPT", "已核对当前候选", "reviewer");
        String archive = adopted.get("archiveId").toString();
        String frozen =
                db.queryForObject(
                        "SELECT manifest_json FROM archives WHERE id=?", String.class, archive);
        var derived =
                working.create(
                        asset,
                        WorkingVersionRequest.parse(request(candidate, "CONTINUE_REPAIR")),
                        "editor");
        assertEquals("glb", queries.inputPayload(derived.id()).get("inputFormat"));
        assertEquals("m", queries.inputPayload(derived.id()).get("units"));
        assertEquals("Y", queries.inputPayload(derived.id()).get("upAxis"));
        assertEquals(
                frozen,
                db.queryForObject(
                        "SELECT manifest_json FROM archives WHERE id=?", String.class, archive));
        assertEquals("ADOPTED", queries.versionRow(candidate).get("status"));
        assertEquals(candidate, queries.versionRow(derived.id()).get("source_version_id"));
    }

    @Test
    void detailAppearanceFlagsComeFromCurrentPublishedAnalysisInsteadOfConstants() {
        var analysis = Values.object(queries.versionRow(canonical).get("analysis_json"));
        analysis.put(
                "source",
                Map.of(
                        "texturesPreserved",
                        true,
                        "geometryOnly",
                        false,
                        "appearance",
                        Map.of("mode", "EMBEDDED_BASE_COLOR", "materialCount", 2)));
        db.update(
                "UPDATE asset_versions SET analysis_json=? WHERE id=?",
                Values.encode(analysis),
                canonical);
        var detail = flow.detail(asset, "viewer");
        assertEquals(true, detail.get("texturesPreserved"));
        assertEquals(false, detail.get("geometryOnly"));
        working.create(
                asset, WorkingVersionRequest.parse(request(source, "RESTORE_INPUT")), "editor");
        var pending = flow.detail(asset, "viewer");
        assertEquals(
                false,
                pending.get("texturesPreserved"),
                "Unanalyzed input does not claim texture preservation");
    }

    @Test
    void permissionsCurrentInputActivityAndProjectLifecycleAreIndependentGates() {
        var body = request(source, "RESTORE_INPUT");
        rejectStatus(403, () -> working.create(asset, WorkingVersionRequest.parse(body), "viewer"));
        rejectStatus(
                403, () -> working.create(asset, WorkingVersionRequest.parse(body), "reviewer"));
        var stale = new LinkedHashMap<>(body);
        stale.put("expectedCurrentVersionId", source);
        rejectStatus(
                409, () -> working.create(asset, WorkingVersionRequest.parse(stale), "editor"));
        db.update("UPDATE projects SET status='ARCHIVED' WHERE id='p'");
        rejectStatus(409, () -> working.create(asset, WorkingVersionRequest.parse(body), "editor"));
        db.update("UPDATE projects SET status='ACTIVE' WHERE id='p'");
        flow.analyze(asset, "editor");
        rejectStatus(409, () -> working.create(asset, WorkingVersionRequest.parse(body), "editor"));
        assertEquals(
                0, db.queryForObject("SELECT COUNT(*) FROM asset_working_actions", Integer.class));
    }

    @Test
    void crossAssetAndCurrentFileAccessPolicyCannotBeBypassedByDerivedInput() {
        var alien =
                flow.upload(
                        "other",
                        "Alien",
                        "mm",
                        "Y",
                        new MockMultipartFile(
                                "file",
                                "other.obj",
                                "application/octet-stream",
                                WorkflowIntegrationTest.OBJ),
                        "bob");
        var cross = request(alien.get("currentVersionId").toString(), "RESTORE_INPUT");
        rejectStatus(
                404, () -> working.create(asset, WorkingVersionRequest.parse(cross), "editor"));
        var policy = downloads.get("p", "alice");
        var rules = Values.object(policy.get("rules"));
        var editor = Values.object(rules.get("EDITOR"));
        editor.put("SOURCE", false);
        rules.put("EDITOR", editor);
        downloads.update("p", Map.of("revision", 0, "rules", rules), "alice");
        rejectStatus(
                403,
                () ->
                        working.create(
                                asset,
                                WorkingVersionRequest.parse(request(source, "RESTORE_INPUT")),
                                "editor"));
        assertEquals(
                0, db.queryForObject("SELECT COUNT(*) FROM asset_working_actions", Integer.class));
    }

    @Test
    void sameRequestConcurrentSubmissionCreatesOneInputAndTask() throws Exception {
        var request = WorkingVersionRequest.parse(request(source, "RESTORE_INPUT"));
        var start = new CountDownLatch(1);
        try (var executor = Executors.newFixedThreadPool(2)) {
            var first =
                    executor.submit(
                            () -> {
                                start.await();
                                return working.create(asset, request, "editor");
                            });
            var second =
                    executor.submit(
                            () -> {
                                start.await();
                                return working.create(asset, request, "editor");
                            });
            start.countDown();
            assertEquals(first.get(15, TimeUnit.SECONDS), second.get(15, TimeUnit.SECONDS));
        }
        assertEquals(
                1, db.queryForObject("SELECT COUNT(*) FROM asset_working_actions", Integer.class));
        assertEquals(2, db.queryForObject("SELECT COUNT(*) FROM task_runs", Integer.class));
    }

    @Test
    void differentRequestsRacingTheSameCurrentVersionHaveOneWinner() throws Exception {
        var firstRequest = WorkingVersionRequest.parse(request(source, "RESTORE_INPUT"));
        var secondRequest = WorkingVersionRequest.parse(request(source, "RESTORE_INPUT"));
        var start = new CountDownLatch(1);
        try (var executor = Executors.newFixedThreadPool(2)) {
            var futures =
                    List.of(
                            executor.submit(
                                    () -> {
                                        start.await();
                                        return createStatus(firstRequest);
                                    }),
                            executor.submit(
                                    () -> {
                                        start.await();
                                        return createStatus(secondRequest);
                                    }));
            start.countDown();
            var statuses =
                    List.of(
                            futures.get(0).get(15, TimeUnit.SECONDS),
                            futures.get(1).get(15, TimeUnit.SECONDS));
            assertTrue(statuses.contains(201));
            assertTrue(statuses.contains(409));
        }
        assertEquals(
                1, db.queryForObject("SELECT COUNT(*) FROM asset_working_actions", Integer.class));
        assertEquals(2, db.queryForObject("SELECT COUNT(*) FROM task_runs", Integer.class));
    }

    int createStatus(WorkingVersionRequest request) {
        try {
            working.create(asset, request, "editor");
            return 201;
        } catch (ResponseStatusException error) {
            return error.getStatusCode().value();
        }
    }

    @Test
    void uploadSessionAcceptsExplicitScanProvenanceAndZipWithoutChangingLegacyDefaults()
            throws Exception {
        byte[] bytes =
                zip(
                        Map.of(
                                "mesh.obj",
                                new String(WorkflowIntegrationTest.OBJ, StandardCharsets.UTF_8)));
        String digest =
                java.util.HexFormat.of()
                        .formatHex(
                                java.security.MessageDigest.getInstance("SHA-256").digest(bytes));
        Map<String, Object> metadata =
                new LinkedHashMap<>(
                        Map.of(
                                "projectId",
                                "p",
                                "name",
                                "Scan import",
                                "filename",
                                "capture.zip",
                                "sizeBytes",
                                bytes.length,
                                "sha256",
                                digest,
                                "units",
                                "cm",
                                "upAxis",
                                "Z",
                                "sourceType",
                                "SCAN",
                                "idempotencyKey",
                                "scan-provenance-" + UUID.randomUUID()));
        mvc.perform(
                        post("/api/v1/upload-sessions")
                                .with(user("editor"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(Values.encode(metadata)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.sourceType").value("SCAN"));
        metadata.remove("sourceType");
        metadata.put("idempotencyKey", "local-provenance-" + UUID.randomUUID());
        mvc.perform(
                        post("/api/v1/upload-sessions")
                                .with(user("editor"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(Values.encode(metadata)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.sourceType").value("LOCAL_IMPORT"));
        metadata.put("sourceType", "SDK_SCANNING");
        mvc.perform(
                        post("/api/v1/upload-sessions")
                                .with(user("editor"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(Values.encode(metadata)))
                .andExpect(status().isBadRequest());
    }

    @Test
    void malformedWorkingOperationsFailBeforeStateChanges() throws Exception {
        for (var change :
                List.of(
                        Map.of("operation", "SHELL"),
                        Map.of("requestId", "short"),
                        Map.of("sourceVersionId", ""),
                        Map.of("other", "field"),
                        Map.of("operation", "PREPROCESS", "preprocessing", Map.of()),
                        Map.of(
                                "operation",
                                "PREPROCESS",
                                "preprocessing",
                                Map.of("targetFaces", 4.0)),
                        Map.of(
                                "operation",
                                "PREPROCESS",
                                "preprocessing",
                                Map.of("smoothingIterations", 6)),
                        Map.of(
                                "operation",
                                "PREPROCESS",
                                "preprocessing",
                                Map.of("repairWinding", "true")))) {
            var body = request(source, "RESTORE_INPUT");
            body.putAll(change);
            mvc.perform(
                            post("/api/v1/assets/" + asset + "/working-versions")
                                    .with(user("editor"))
                                    .with(csrf())
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(Values.encode(body)))
                    .andExpect(status().isBadRequest());
        }
        assertEquals(1, db.queryForObject("SELECT COUNT(*) FROM task_runs", Integer.class));
        assertEquals(
                0, db.queryForObject("SELECT COUNT(*) FROM asset_working_actions", Integer.class));
    }

    @Test
    void catalogFiltersAreAppliedBeforePaginationAndReturnBoundedPreviewMetadata()
            throws Exception {
        for (int index = 0; index < 25; index++) {
            db.update(
                    "INSERT INTO assets(id,project_id,name,units,up_axis,status,source_type,created_by,created_at,updated_at) VALUES(?,'p',?,'mm','Y',?,?, 'alice',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",
                    "catalog-" + index,
                    "Catalog " + index,
                    index % 2 == 0 ? "ARCHIVED" : "READY",
                    index < 20 ? "SCAN" : "LOCAL_IMPORT");
        }
        var page = catalog.list("p", "", "SCAN", "archived", 2, 3, "viewer");
        assertEquals(10L, ((Number) page.get("total")).longValue());
        assertEquals(3, ((List<?>) page.get("items")).size());
        var summary =
                catalog.list("p", "Original", "LOCAL_IMPORT", "boundary_pending", 1, 10, "viewer");
        String encoded = Values.encode(summary);
        assertTrue(encoded.contains("\"dimensionsMm\":[10.0,20.0,30.0]"));
        assertTrue(encoded.contains("\"format\":\"glb\""));
        assertFalse(encoded.contains("objectKey"));
        assertFalse(encoded.contains("vertexIndices"));
        mvc.perform(
                        get("/api/v1/assets")
                                .param("projectId", "p")
                                .param("source", "fake")
                                .with(user("viewer")))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/assets").param("projectId", "p").with(user("bob")))
                .andExpect(status().isNotFound());
    }

    @Test
    void catalogStageReflectsRejectedCandidatesAndNewPlanningBeforePagination() {
        db.update(
                "INSERT INTO asset_versions(id,asset_id,kind,source_version_id,status,created_at) VALUES(?,?,'CANDIDATE',?,'REJECTED',CURRENT_TIMESTAMP)",
                UUID.randomUUID().toString(),
                asset,
                canonical);
        assertEquals(
                1L,
                ((Number) catalog.list("p", "", "ALL", "rejected", 1, 1, "viewer").get("total"))
                        .longValue());
        String plan = UUID.randomUUID().toString();
        db.update(
                "INSERT INTO repair_plans(id,asset_id,input_version_id,goal,status,created_by,created_at) VALUES(?,?,?,'Retry goal','GENERATING','editor',CURRENT_TIMESTAMP)",
                plan,
                asset,
                canonical);
        assertEquals(
                1L,
                ((Number) catalog.list("p", "", "ALL", "running", 1, 1, "viewer").get("total"))
                        .longValue());
        assertEquals(
                0L,
                ((Number) catalog.list("p", "", "ALL", "rejected", 1, 1, "viewer").get("total"))
                        .longValue());
        db.update(
                "UPDATE repair_plans SET status='DRAFT',draft_json=? WHERE id=?",
                Values.encode(Map.of("strategy", "planar_patch_v1")),
                plan);
        assertEquals(
                1L,
                ((Number) catalog.list("p", "", "ALL", "plan_pending", 1, 1, "viewer").get("total"))
                        .longValue());
    }

    @Test
    void objMaterialZipIsAdmittedWhileUnsafeOrAmbiguousBundlesAreRejected() throws Exception {
        byte[] bundle =
                zip(
                        Map.of(
                                "mesh.obj",
                                new String(WorkflowIntegrationTest.OBJ, StandardCharsets.UTF_8),
                                "material.mtl",
                                "newmtl wood\nKd 0.2 0.1 0.05\n"));
        ModelFiles.validate("zip", bundle);
        var uploaded =
                flow.upload(
                        "p",
                        "ZIP scan",
                        "cm",
                        "Z",
                        new MockMultipartFile("file", "scan.zip", "application/zip", bundle),
                        "SCAN",
                        "editor");
        assertEquals("真实扫描", uploaded.get("sourceType"));
        var payload = queries.inputPayload(uploaded.get("currentVersionId").toString());
        assertEquals("zip", payload.get("inputFormat"));
        assertEquals("cm", payload.get("units"));
        assertEquals("Z", payload.get("upAxis"));
        for (var entries :
                List.of(
                        Map.of("../mesh.obj", "bad"),
                        Map.of("mesh.obj", "a", "second.obj", "b"),
                        Map.of("mesh.obj", "a", "script.js", "bad"),
                        Map.of("mesh.obj", "a", "MESH.OBJ", "b")))
            rejectStatus(400, () -> ModelFiles.validate("zip", zip(entries)));
        rejectStatus(400, () -> ModelFiles.validate("zip", new byte[] {1, 2, 3, 4}));
    }

    static byte[] zip(Map<String, String> entries) {
        try {
            var bytes = new ByteArrayOutputStream();
            try (var stream = new ZipOutputStream(bytes)) {
                for (var entry : entries.entrySet()) {
                    stream.putNextEntry(new ZipEntry(entry.getKey()));
                    stream.write(entry.getValue().getBytes(StandardCharsets.UTF_8));
                    stream.closeEntry();
                }
            }
            return bytes.toByteArray();
        } catch (Exception error) {
            throw new AssertionError(error);
        }
    }
}
