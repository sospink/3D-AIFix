package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.reform.platform.common.Values;
import com.reform.platform.infrastructure.storage.ObjectStorageService;
import com.reform.platform.modules.archive.service.ArchiveExportService;
import com.reform.platform.modules.project.service.DownloadPolicyService;
import com.reform.platform.modules.reference.service.VersionContextService;
import com.reform.platform.modules.repair.service.WorkflowService;
import com.reform.platform.modules.task.service.TaskService;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.nio.file.Files;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;
import javax.imageio.ImageIO;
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
import org.springframework.web.server.ResponseStatusException;

@SpringBootTest(classes = {AifixApplication.class, DownloadPolicyIntegrationTest.Storage.class})
@AutoConfigureMockMvc
@ActiveProfiles("test")
class DownloadPolicyIntegrationTest {
    static final class MemoryStorage implements ObjectStorageService {
        final Map<String, byte[]> objects = new ConcurrentHashMap<>();
        int reads;
        Consumer<String> onRead;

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
            objects.put(key, bytes.clone());
        }

        public byte[] get(String key) {
            reads++;
            var bytes = objects.get(key).clone();
            var callback = onRead;
            if (callback != null) callback.accept(key);
            return bytes;
        }

        public void delete(String key) {
            objects.remove(key);
        }
    }

    @TestConfiguration
    static class Storage {
        @Bean
        @Primary
        MemoryStorage controlledStorage() {
            return new MemoryStorage();
        }
    }

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;
    @Autowired WorkflowService flow;
    @Autowired TaskService tasks;
    @Autowired VersionContextService contexts;
    @Autowired ArchiveExportService exports;
    @Autowired DownloadPolicyService policies;
    @Autowired MemoryStorage storage;
    WorkflowIntegrationTest fixture;
    final String base = "/api/v1/projects/p/download-policy";

    @BeforeEach
    void setup() {
        fixture = new WorkflowIntegrationTest();
        fixture.mvc = mvc;
        fixture.db = db;
        fixture.flow = flow;
        fixture.tasks = tasks;
        fixture.setup();
        storage.onRead = null;
        storage.reads = 0;
        storage.objects.clear();
    }

    Map<String, Map<String, Boolean>> rules() {
        Map<String, Map<String, Boolean>> result = new LinkedHashMap<>();
        for (String role : DownloadPolicyService.ROLES) {
            Map<String, Boolean> row = new LinkedHashMap<>();
            for (String category : DownloadPolicyService.CATEGORIES) row.put(category, true);
            result.put(role, row);
        }
        return result;
    }

    Map<String, Object> save(Map<String, Map<String, Boolean>> rules) {
        return policies.update(
                "p",
                Map.of("revision", policies.get("p", "alice").get("revision"), "rules", rules),
                "alice");
    }

    void deny(String role, String category) {
        var rules = rules();
        rules.get(role).put(category, false);
        save(rules);
    }

    static void denied(int expected, org.junit.jupiter.api.function.Executable operation) {
        var error = assertThrows(ResponseStatusException.class, operation);
        assertEquals(expected, error.getStatusCode().value(), error.getReason());
    }

    Map<String, Object> readyAsset() {
        return fixture.finishAnalysis(fixture.upload());
    }

    Map<String, Object> repairedAsset() {
        var ready = readyAsset();
        fixture.finishRepair(fixture.createDraft(ready), fixture.quality());
        return flow.detail(ready.get("id").toString(), "alice");
    }

    List<Map<String, Object>> files(Map<String, Object> asset, String kind) {
        for (Object raw : (List<?>) asset.get("versions")) {
            var version = Values.object(raw);
            if (kind.equals(version.get("kind")))
                return ((List<?>) version.get("files")).stream().map(Values::object).toList();
        }
        throw new AssertionError("Missing version " + kind);
    }

    record Archive(String id, String asset, String input, String reference) {}

    Archive archive(boolean image) throws Exception {
        var ready = readyAsset();
        String asset = ready.get("id").toString(),
                input = ready.get("currentVersionId").toString(),
                reference = null;
        if (image) {
            var output = new ByteArrayOutputStream();
            ImageIO.write(new BufferedImage(2, 2, BufferedImage.TYPE_INT_RGB), "png", output);
            contexts.image(
                    asset,
                    input,
                    0,
                    "历史参考",
                    "只验证访问边界，不代表图像理解",
                    new MockMultipartFile(
                            "file", "reference.png", "image/png", output.toByteArray()),
                    "alice");
            reference =
                    db.queryForObject(
                            "SELECT id FROM asset_references WHERE asset_id=?",
                            String.class,
                            asset);
        }
        var completed = fixture.finishRepair(fixture.createDraft(ready), fixture.quality());
        var decision =
                flow.decide(
                        asset,
                        completed.get("outputVersionId").toString(),
                        "ADOPT",
                        "合成流程验收，无真值形状精度",
                        "alice");
        return new Archive(decision.get("archiveId").toString(), asset, input, reference);
    }

    @Test
    void defaultPolicyIsCompatibleAndStrictUpdateHasIndependentOptimisticRevision()
            throws Exception {
        mvc.perform(get(base).with(user("viewer")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.revision").value(0))
                .andExpect(jsonPath("$.data.effective.SOURCE").value(true))
                .andExpect(jsonPath("$.data.currentRole").value("VIEWER"))
                .andExpect(jsonPath("$.data.canManage").value(false));
        var matrix = rules();
        matrix.get("VIEWER").put("SOURCE", false);
        var changed = policies.update("p", Map.of("revision", 0, "rules", matrix), "alice");
        assertEquals(1, changed.get("revision"));
        assertEquals(true, changed.get("canManage"));
        Instant.parse(changed.get("updatedAt").toString());
        assertEquals(
                false, Values.object(policies.get("p", "viewer").get("effective")).get("SOURCE"));
        assertEquals(
                0, db.queryForObject("SELECT revision FROM projects WHERE id='p'", Integer.class));
        denied(409, () -> policies.update("p", Map.of("revision", 0, "rules", rules()), "alice"));
        assertEquals(
                1,
                db.queryForObject(
                        "SELECT COUNT(*) FROM audit_events WHERE action_name='DOWNLOAD_POLICY_UPDATED'",
                        Integer.class));
    }

    @Test
    void onlyOwnersManageButEveryMemberCanReadAndCrossProjectAccessIsMissing() throws Exception {
        mvc.perform(get(base)).andExpect(status().isUnauthorized());
        for (String role : List.of("editor", "reviewer", "viewer")) {
            mvc.perform(get(base).with(user(role))).andExpect(status().isOk());
            mvc.perform(
                            put(base)
                                    .with(user(role))
                                    .with(csrf())
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(
                                            Values.encode(Map.of("revision", 0, "rules", rules()))))
                    .andExpect(status().isForbidden());
        }
        mvc.perform(get(base).with(user("bob"))).andExpect(status().isNotFound());
        mvc.perform(
                        put(base)
                                .with(user("bob"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(Values.encode(Map.of("revision", 0, "rules", rules()))))
                .andExpect(status().isNotFound());
        mvc.perform(
                        put(base)
                                .with(user("alice"))
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(Values.encode(Map.of("revision", 0, "rules", rules()))))
                .andExpect(status().isForbidden());
        mvc.perform(
                        put(base)
                                .with(user("admin"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(Values.encode(Map.of("revision", 0, "rules", rules()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.updatedBy").value("admin"));
    }

    @Test
    void matrixRejectsPartialUnknownAndNonBooleanRulesAndEveryInvalidRevisionShape()
            throws Exception {
        for (String revision :
                List.of(
                        "null",
                        "-1",
                        "1.0",
                        "true",
                        "\"0\"",
                        "2147483647",
                        "99999999999999999999999")) {
            mvc.perform(
                            put(base)
                                    .with(user("alice"))
                                    .with(csrf())
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(
                                            "{\"revision\":"
                                                    + revision
                                                    + ",\"rules\":"
                                                    + Values.encode(rules())
                                                    + "}"))
                    .andExpect(status().isBadRequest());
        }
        var incomplete = rules();
        incomplete.remove("VIEWER");
        var extra = rules();
        extra.put("ADMIN", new LinkedHashMap<>(rules().get("OWNER")));
        var missingCategory = rules();
        missingCategory.get("VIEWER").remove("ARCHIVE");
        var extraCategory = rules();
        extraCategory.get("EDITOR").put("DOWNLOAD", true);
        for (Object invalid :
                List.of(
                        incomplete,
                        extra,
                        missingCategory,
                        extraCategory,
                        Values.encode(rules()),
                        true,
                        List.of())) {
            mvc.perform(
                            put(base)
                                    .with(user("alice"))
                                    .with(csrf())
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(
                                            Values.encode(Map.of("revision", 0, "rules", invalid))))
                    .andExpect(status().isBadRequest());
        }
        for (String value : List.of("null", "\"false\"", "0", "[]", "{}")) {
            String json =
                    Values.encode(rules()).replaceFirst("\"SOURCE\":true", "\"SOURCE\":" + value);
            mvc.perform(
                            put(base)
                                    .with(user("alice"))
                                    .with(csrf())
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content("{\"revision\":0,\"rules\":" + json + "}"))
                    .andExpect(status().isBadRequest());
        }
        mvc.perform(
                        put(base)
                                .with(user("alice"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        Values.encode(
                                                Map.of(
                                                        "revision",
                                                        0,
                                                        "rules",
                                                        rules(),
                                                        "skipAuthorization",
                                                        true))))
                .andExpect(status().isBadRequest());
        assertEquals(0, policies.get("p", "alice").get("revision"));
    }

    @Test
    void roleAndActualVersionKindControlAllSourceWorkingCandidatePatchPreviewAndReportBytes()
            throws Exception {
        var asset = repairedAsset();
        for (String category : List.of("SOURCE", "WORKING", "CANDIDATE", "REPORT")) {
            deny("VIEWER", category);
            for (String kind : List.of("SOURCE", "CANONICAL", "CANDIDATE"))
                for (var file : files(asset, kind)) {
                    String actual =
                            file.get("role").equals("report")
                                    ? "REPORT"
                                    : kind.equals("CANONICAL") ? "WORKING" : kind;
                    mvc.perform(get(file.get("contentUrl").toString()).with(user("viewer")))
                            .andExpect(status().is(actual.equals(category) ? 403 : 200));
                }
            assertNotNull(
                    flow.detail(asset.get("id").toString(), "viewer").get("versions"),
                    "Policy restricts file bytes, not project metadata");
        }
        var source = files(asset, "SOURCE").getFirst();
        mvc.perform(get(source.get("contentUrl").toString()).with(user("bob")))
                .andExpect(status().isNotFound());
        // A copied content URL never authorizes access. The current server policy is the authority.
        deny("EDITOR", "SOURCE");
        mvc.perform(get(source.get("contentUrl").toString()).with(user("editor")))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("HTTP_403"));
        mvc.perform(get(source.get("contentUrl").toString()).with(user("reviewer")))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"));
    }

    @Test
    void ownerAndAdminCanRecoverAfterDenyingOwnBytesEvenWhenProjectIsArchived() throws Exception {
        var asset = readyAsset();
        String source = files(asset, "SOURCE").getFirst().get("id").toString();
        var allDenied = rules();
        allDenied.get("OWNER").replaceAll((category, allowed) -> false);
        save(allDenied);
        for (String owner : List.of("alice", "admin")) {
            denied(403, () -> flow.download(source, owner));
            assertEquals(true, policies.get("p", owner).get("canManage"));
            mvc.perform(get("/api/v1/projects/p/members").with(user(owner)))
                    .andExpect(status().isOk());
        }
        db.update("UPDATE projects SET status='ARCHIVED' WHERE id='p'");
        policies.update("p", Map.of("revision", 1, "rules", rules()), "admin");
        assertArrayEquals(WorkflowIntegrationTest.OBJ, flow.download(source, "alice").bytes());
        assertArrayEquals(WorkflowIntegrationTest.OBJ, flow.download(source, "admin").bytes());
        assertEquals(
                "ARCHIVED",
                db.queryForObject("SELECT status FROM projects WHERE id='p'", String.class));
        assertEquals(2, policies.get("p", "alice").get("revision"));
    }

    @Test
    void archivePolicyCoversDetailsManifestInfoAndZipButLeavesListMetadataReadable()
            throws Exception {
        var archive = archive(false);
        String path = "/api/v1/archives/" + archive.id();
        deny("VIEWER", "ARCHIVE");
        mvc.perform(get("/api/v1/archives").param("projectId", "p").with(user("viewer")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(1));
        for (String suffix : List.of("", "/manifest", "/export-info", "/export")) {
            mvc.perform(get(path + suffix).with(user("viewer")))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.error.code").value("HTTP_403"));
        }
        String source =
                files(flow.detail(archive.asset(), "viewer"), "SOURCE")
                        .getFirst()
                        .get("id")
                        .toString();
        assertArrayEquals(WorkflowIntegrationTest.OBJ, flow.download(source, "viewer").bytes());
        save(rules());
        assertNotNull(flow.archive(archive.id(), "viewer").get("manifest"));
    }

    @Test
    void forbiddenIncludedCategoryRejectsWholeZipBeforeStorageAndNeverProducesAPartialBundle()
            throws Exception {
        var archive = archive(true);
        String immutable =
                db.queryForObject(
                        "SELECT manifest_json FROM archives WHERE id=?",
                        String.class,
                        archive.id());
        for (String category : List.of("SOURCE", "WORKING", "CANDIDATE", "REPORT", "REFERENCE")) {
            deny("VIEWER", category);
            storage.reads = 0;
            denied(403, () -> exports.info(archive.id(), "viewer"));
            denied(403, () -> exports.build(archive.id(), "viewer"));
            assertEquals(
                    0,
                    storage.reads,
                    "All categories must be checked before touching object storage");
        }
        assertEquals(
                immutable,
                db.queryForObject(
                        "SELECT manifest_json FROM archives WHERE id=?",
                        String.class,
                        archive.id()));
        save(rules());
        try (var bundle = exports.build(archive.id(), "viewer")) {
            assertTrue(Files.size(bundle.path()) > 0);
        }
    }

    @Test
    void detachedHistoricalReferenceImagesAlsoObeyCurrentReferencePolicy() throws Exception {
        var archive = archive(true);
        contexts.delete(archive.asset(), archive.input(), archive.reference(), 1, "alice");
        deny("VIEWER", "REFERENCE");
        String url =
                "/api/v1/assets/"
                        + archive.asset()
                        + "/versions/"
                        + archive.input()
                        + "/references/"
                        + archive.reference()
                        + "/content";
        mvc.perform(get(url).with(user("viewer"))).andExpect(status().isForbidden());
        mvc.perform(get(url).param("download", "true").with(user("viewer")))
                .andExpect(status().isForbidden());
        assertNotNull(flow.archive(archive.id(), "viewer").get("manifest"));
        denied(403, () -> exports.build(archive.id(), "viewer"));
        save(rules());
        mvc.perform(get(url).with(user("viewer"))).andExpect(status().isOk());
    }

    @Test
    void bytesReadBeforePolicyRevocationCannotBeReturnedByTheResponse() throws Exception {
        var asset = readyAsset();
        var source = files(asset, "SOURCE").getFirst();
        String file = source.get("id").toString();
        String key =
                db.queryForObject(
                        "SELECT object_key FROM asset_files WHERE id=?", String.class, file);
        storage.onRead =
                object -> {
                    if (object.equals(key)) {
                        storage.onRead = null;
                        deny("VIEWER", "SOURCE");
                    }
                };
        mvc.perform(get(source.get("contentUrl").toString()).with(user("viewer")))
                .andExpect(status().isForbidden())
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON));
        save(rules());
        storage.onRead =
                object -> {
                    if (object.equals(key)) {
                        storage.onRead = null;
                        db.update(
                                "UPDATE project_members SET member_role='EDITOR' WHERE project_id='p' AND username='viewer'");
                    }
                };
        var matrix = rules();
        matrix.get("EDITOR").put("SOURCE", false);
        save(matrix);
        denied(403, () -> flow.download(file, "viewer"));
        db.update(
                "UPDATE project_members SET member_role='VIEWER' WHERE project_id='p' AND username='viewer'");
        save(rules());
        storage.onRead =
                object -> {
                    if (object.equals(key)) {
                        storage.onRead = null;
                        db.update(
                                "DELETE FROM project_members WHERE project_id='p' AND username='viewer'");
                    }
                };
        denied(404, () -> flow.download(file, "viewer"));
    }

    @Test
    void finalZipRecheckRejectsAnEarlierCategoryRevokedDuringTheLastReferenceRead()
            throws Exception {
        var archive = archive(true);
        String referenceKey =
                db.queryForObject(
                        "SELECT object_key FROM asset_references WHERE id=?",
                        String.class,
                        archive.reference());
        for (int attempt = 0; attempt < 3; attempt++) {
            save(rules());
            storage.onRead =
                    key -> {
                        if (key.equals(referenceKey)) {
                            storage.onRead = null;
                            deny("VIEWER", "SOURCE");
                        }
                    };
            // The last reference remains allowed. Only the final whole-graph policy check sees the
            // revoked source.
            denied(403, () -> exports.build(archive.id(), "viewer"));
        }
        save(rules());
        try (var bundle = exports.build(archive.id(), "viewer")) {
            assertTrue(Files.size(bundle.path()) > 0, "Failed builds must release their slot");
        }
    }

    @Test
    void archiveWithoutImagesDoesNotRequireReferencePermissionAndReportsActualCategories()
            throws Exception {
        var archive = archive(false);
        deny("VIEWER", "REFERENCE");
        var info = exports.info(archive.id(), "viewer");
        assertEquals(false, info.get("includesReferenceImages"));
        assertEquals(
                List.of("SOURCE", "WORKING", "CANDIDATE", "REPORT", "ARCHIVE"),
                info.get("requiredCategories"));
        try (var bundle = exports.build(archive.id(), "viewer")) {
            assertTrue(Files.size(bundle.path()) > 0);
        }
    }

    @Test
    void referencePermissionIsRecheckedAfterObjectReadBeforeReturningImageBytes() throws Exception {
        var archive = archive(true);
        String key =
                db.queryForObject(
                        "SELECT object_key FROM asset_references WHERE id=?",
                        String.class,
                        archive.reference());
        storage.onRead =
                object -> {
                    if (object.equals(key)) {
                        storage.onRead = null;
                        deny("VIEWER", "REFERENCE");
                    }
                };
        String url =
                "/api/v1/assets/"
                        + archive.asset()
                        + "/versions/"
                        + archive.input()
                        + "/references/"
                        + archive.reference()
                        + "/content";
        mvc.perform(get(url).with(user("viewer")))
                .andExpect(status().isForbidden())
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON));
        assertNotNull(flow.archive(archive.id(), "viewer").get("manifest"));
    }

    @Test
    void unknownVersionKindsCannotFallBackToAnAllowedFileCategory() {
        var uploaded = fixture.upload();
        var source = files(uploaded, "SOURCE").getFirst();
        String file = source.get("id").toString();
        db.update(
                "UPDATE asset_versions SET kind='FUTURE_UNCLASSIFIED_KIND' WHERE id=?",
                source.get("versionId"));
        storage.reads = 0;
        denied(403, () -> flow.download(file, "viewer"));
        assertEquals(0, storage.reads);
    }

    @Test
    void concurrentSameRevisionUpdatesHaveOneWinnerAndNoMixedPolicyMatrix() throws Exception {
        var first = rules();
        first.get("VIEWER").put("SOURCE", false);
        var second = rules();
        second.get("VIEWER").put("REPORT", false);
        var pool = Executors.newFixedThreadPool(2);
        try {
            var attempts = new ArrayList<java.util.concurrent.Future<Integer>>();
            for (var matrix : List.of(first, second))
                attempts.add(
                        pool.submit(
                                () -> {
                                    try {
                                        policies.update(
                                                "p",
                                                Map.of("revision", 0, "rules", matrix),
                                                "alice");
                                        return 200;
                                    } catch (ResponseStatusException error) {
                                        return error.getStatusCode().value();
                                    }
                                }));
            var statuses = new ArrayList<Integer>();
            for (var attempt : attempts) statuses.add(attempt.get(10, TimeUnit.SECONDS));
            assertEquals(List.of(200, 409), statuses.stream().sorted().toList());
            var result = policies.get("p", "viewer");
            assertEquals(1, result.get("revision"));
            var effective = Values.object(result.get("effective"));
            assertTrue(
                    Boolean.TRUE.equals(effective.get("SOURCE"))
                            ^ Boolean.TRUE.equals(effective.get("REPORT")));
            assertEquals(
                    1,
                    db.queryForObject(
                            "SELECT COUNT(*) FROM audit_events WHERE action_name='DOWNLOAD_POLICY_UPDATED'",
                            Integer.class));
        } finally {
            pool.shutdownNow();
            assertTrue(pool.awaitTermination(5, TimeUnit.SECONDS));
        }
    }

    @Test
    void internalLeaseInputAndArtifactTransportIgnoreWebPolicyButStillRequireValidLease()
            throws Exception {
        var uploaded = fixture.upload();
        String source = files(uploaded, "SOURCE").getFirst().get("id").toString();
        var matrix = rules();
        matrix.get("OWNER").replaceAll((category, allowed) -> false);
        save(matrix);
        denied(403, () -> flow.download(source, "alice"));
        var claimed = fixture.claim();
        String task = claimed.get("id").toString(), lease = claimed.get("leaseToken").toString();
        mvc.perform(
                        get("/internal/worker/tasks/" + task + "/input")
                                .header("Authorization", WorkflowIntegrationTest.WORKER)
                                .header("X-Task-Lease", lease))
                .andExpect(status().isOk())
                .andExpect(content().bytes(WorkflowIntegrationTest.OBJ));
        mvc.perform(
                        get("/internal/worker/tasks/" + task + "/input")
                                .header("Authorization", WorkflowIntegrationTest.WORKER)
                                .header("X-Task-Lease", "stale-lease"))
                .andExpect(status().isConflict());
        var artifacts = fixture.artifacts(claimed, "canonical", "preview", "report");
        tasks.complete(
                task,
                lease,
                Map.of(
                        "kind",
                        "MESH_ANALYSIS",
                        "assetVersionId",
                        fixture.taskPayload(claimed).get("assetVersionId"),
                        "analysis",
                        fixture.analysis(),
                        "artifacts",
                        artifacts));
        assertEquals("READY", flow.detail(uploaded.get("id").toString(), "alice").get("status"));
        for (var file : files(flow.detail(uploaded.get("id").toString(), "alice"), "CANONICAL"))
            denied(403, () -> flow.download(file.get("id").toString(), "alice"));
    }
}
