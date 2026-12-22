package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.reform.platform.common.Values;
import com.reform.platform.modules.archive.service.ArchiveExportService;
import com.reform.platform.modules.auth.service.Access;
import com.reform.platform.modules.project.service.DownloadPolicyService;
import com.reform.platform.modules.reference.service.VersionContextService;
import com.reform.platform.modules.repair.service.WorkflowService;
import com.reform.platform.modules.task.service.TaskService;
import com.reform.platform.modules.vision.service.ReferenceVisionService;
import com.reform.platform.modules.vision.service.VisionThumbnail;
import java.awt.Color;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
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
import org.springframework.web.server.ResponseStatusException;

@SpringBootTest(
        classes = {AifixApplication.class, DownloadPolicyIntegrationTest.Storage.class},
        properties = {
            "app.vision.enabled=true",
            "app.vision.proxy-supported=true",
            "HARNESS_PROVIDER=proxy",
            "AI_PROXY_BASE_URL=http://127.0.0.1:8317/v1",
            "AI_PROXY_MODEL=gpt-6.1-sol",
            "AI_PROXY_API_KEY=unit-test-only-not-a-real-key"
        })
@AutoConfigureMockMvc
@ActiveProfiles("test")
class ReferenceVisionIntegrationTest {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;
    @Autowired WorkflowService flow;
    @Autowired TaskService tasks;
    @Autowired VersionContextService contexts;
    @Autowired DownloadPolicyService policies;
    @Autowired ReferenceVisionService vision;
    @Autowired Access access;
    @Autowired ArchiveExportService exports;
    @Autowired DownloadPolicyIntegrationTest.MemoryStorage storage;
    @Autowired com.reform.platform.modules.vision.mapper.ReferenceVisionMapper visionMapper;
    WorkflowIntegrationTest fixture;
    String asset, version, reference;
    int contextRevision;
    static final String HARNESS = "Bearer test-harness-token-not-for-deployment-1234567890";

    @BeforeEach
    void setup() throws Exception {
        fixture = new WorkflowIntegrationTest();
        fixture.mvc = mvc;
        fixture.db = db;
        fixture.flow = flow;
        fixture.tasks = tasks;
        fixture.setup();
        storage.onRead = null;
        storage.reads = 0;
        storage.objects.clear();
        var ready = fixture.finishAnalysis(fixture.upload());
        asset = ready.get("id").toString();
        version = ready.get("currentVersionId").toString();
        var image = png(64, 48, false);
        contexts.image(
                asset,
                version,
                0,
                "合成红色图片",
                "仅验证图像传输，不代表实物测量",
                new MockMultipartFile("file", "red.png", "image/png", image),
                "alice");
        reference =
                db.queryForObject(
                        "SELECT id FROM asset_references WHERE asset_id=?", String.class, asset);
        contextRevision = 1;
    }

    static byte[] png(int width, int height, boolean transparent) throws Exception {
        var image =
                new BufferedImage(
                        width,
                        height,
                        transparent ? BufferedImage.TYPE_INT_ARGB : BufferedImage.TYPE_INT_RGB);
        var graphics = image.createGraphics();
        graphics.setColor(transparent ? new Color(255, 0, 0, 0) : Color.RED);
        graphics.fillRect(0, 0, width, height);
        graphics.dispose();
        var bytes = new ByteArrayOutputStream();
        ImageIO.write(image, "png", bytes);
        return bytes.toByteArray();
    }

    String createPath() {
        return "/api/v1/assets/"
                + asset
                + "/versions/"
                + version
                + "/references/"
                + reference
                + "/vision-requests";
    }

    Map<String, Object> input(String key) {
        return new LinkedHashMap<>(
                Map.of(
                        "revision",
                        contextRevision,
                        "consent",
                        true,
                        "idempotencyKey",
                        key,
                        "expectedProvider",
                        "proxy",
                        "expectedModel",
                        "gpt-6.1-sol"));
    }

    Map<String, Object> create(String key) {
        return vision.create(asset, version, reference, input(key), "alice");
    }

    Map<String, Object> claim() {
        var task =
                tasks.claimHarness(
                        "vision-test", List.of("AGENT_PLAN", ReferenceVisionService.TYPE));
        assertNotNull(task);
        assertEquals(ReferenceVisionService.TYPE, task.get("type"));
        return task;
    }

    Map<String, Object> output(Map<String, Object> request, String normalized) {
        return new LinkedHashMap<>(
                Map.of(
                        "kind",
                        "REFERENCE_VISION",
                        "requestId",
                        request.get("id"),
                        "assetVersionId",
                        version,
                        "referenceId",
                        reference,
                        "sourceSha256",
                        request.get("sourceSha256"),
                        "normalizedSha256",
                        normalized,
                        "provider",
                        "proxy",
                        "model",
                        "gpt-6.1-sol",
                        "result",
                        Map.of(
                                "observations",
                                List.of("图中可见红色区域"),
                                "uncertainties",
                                List.of("无法从此图确认实际尺寸"),
                                "limitations",
                                List.of("这是图像观察建议，不是实物测量或修复几何"))));
    }

    Map<String, Object> complete(String key) {
        var request = create(key);
        var task = claim();
        String id = task.get("id").toString(), lease = task.get("leaseToken").toString();
        var image = vision.image(id, lease);
        tasks.completeHarness(id, lease, output(request, image.sha256()));
        return vision.get(request.get("id").toString(), "alice");
    }

    static void rejected(int expected, org.junit.jupiter.api.function.Executable operation) {
        var error = assertThrows(ResponseStatusException.class, operation);
        assertEquals(expected, error.getStatusCode().value(), error.getReason());
    }

    void restrict(String role) {
        var policy = policies.get("p", "alice");
        var matrix = Values.object(policy.get("rules"));
        var row = Values.object(matrix.get(role));
        row.put("REFERENCE", false);
        matrix.put(role, row);
        policies.update("p", Map.of("revision", policy.get("revision"), "rules", matrix), "alice");
    }

    ReferenceVisionService service(
            boolean enabled, boolean supported, String provider, String model) {
        return new ReferenceVisionService(
                visionMapper,
                access,
                policies,
                contexts,
                flow,
                storage,
                enabled,
                supported,
                true,
                provider,
                model,
                "unit-test-only-not-a-real-key",
                false);
    }

    @Test
    void queueRequiresExplicitConsentStrictFieldsAndTheDisplayedProviderAndModel()
            throws Exception {
        mvc.perform(get("/api/v1/system/resources").with(user("alice")))
                .andExpect(jsonPath("$.data.referenceVision.available").value(true));
        for (var change :
                List.of(
                        Map.of("consent", false),
                        Map.of("consent", "true"),
                        Map.of("revision", "1"),
                        Map.of("revision", 1.0),
                        Map.of("url", "https://untrusted.invalid/image.png"))) {
            var body = input("vision-invalid-body01");
            body.putAll(change);
            mvc.perform(
                            post(createPath())
                                    .with(user("alice"))
                                    .with(csrf())
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(Values.encode(body)))
                    .andExpect(status().isBadRequest());
        }
        var staleModel = input("vision-invalid-model1");
        staleModel.put("expectedModel", "model-before-configuration-change");
        mvc.perform(
                        post(createPath())
                                .with(user("alice"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(Values.encode(staleModel)))
                .andExpect(status().isConflict());
        assertEquals(0, db.queryForObject("SELECT COUNT(*) FROM vision_requests", Integer.class));
        mvc.perform(
                        post(createPath())
                                .with(user("alice"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(Values.encode(input("vision-http-create01"))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.status").value("QUEUED"))
                .andExpect(jsonPath("$.data.model").value("gpt-6.1-sol"));
        assertEquals(
                1,
                db.queryForObject(
                        "SELECT max_attempts FROM task_runs WHERE task_type='REFERENCE_VISION'",
                        Integer.class));
    }

    @Test
    void creationRetryIsIdempotentAndNeverRestartsCancelledWorkOrChangesItsModel()
            throws Exception {
        var created = create("vision-repeat-create1");
        String id = created.get("id").toString();
        assertEquals(id, create("vision-repeat-create1").get("id"));
        assertEquals(1, db.queryForObject("SELECT COUNT(*) FROM vision_requests", Integer.class));
        tasks.cancel(created.get("taskId").toString(), "alice");
        assertEquals("CANCELLED", create("vision-repeat-create1").get("status"));
        // The current configuration can change; an unknown old response still resolves to the old
        // request.
        var changed = service(true, true, "proxy", "another-image-model");
        assertEquals(
                id,
                changed.create(asset, version, reference, input("vision-repeat-create1"), "alice")
                        .get("id"));
        var altered = input("vision-repeat-create1");
        altered.put("expectedModel", "another-image-model");
        rejected(409, () -> changed.create(asset, version, reference, altered, "alice"));
        assertEquals(
                1,
                db.queryForObject(
                        "SELECT COUNT(*) FROM task_runs WHERE task_type='REFERENCE_VISION'",
                        Integer.class));
    }

    @Test
    void onlyHarnessWithVisionCapabilityCanClaimAndCpuCannotReadVisionImages() throws Exception {
        var request = create("vision-capability01");
        assertNull(
                tasks.claim("cpu", List.of("ANALYZE_MODEL", "REPAIR_MODEL", "REFERENCE_VISION")));
        assertNull(tasks.claimHarness("text-only", List.of("AGENT_PLAN")));
        var task = claim();
        var payload = Values.object(task.get("payload"));
        assertEquals(request.get("id"), payload.get("requestId"));
        assertEquals("USER_PROVIDED_REFERENCE_IMAGE", payload.get("evidenceSource"));
        assertFalse(Values.encode(payload).contains("base64"));
        assertFalse(Values.encode(payload).contains("contentUrl"));
        String path = "/internal/harness/tasks/" + task.get("id") + "/vision-image";
        mvc.perform(
                        get(path)
                                .header("Authorization", WorkflowIntegrationTest.WORKER)
                                .header("X-Task-Lease", task.get("leaseToken")))
                .andExpect(status().isUnauthorized());
        mvc.perform(
                        get(path)
                                .header("Authorization", HARNESS)
                                .header("X-Task-Lease", "stale-lease"))
                .andExpect(status().isConflict());
        mvc.perform(
                        get(path)
                                .header("Authorization", HARNESS)
                                .header("X-Task-Lease", task.get("leaseToken")))
                .andExpect(status().isOk())
                .andExpect(content().contentType(MediaType.IMAGE_JPEG))
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(
                        header().string("X-Source-Sha256", request.get("sourceSha256").toString()));
    }

    @Test
    void normalizationIsBoundedMetadataFreeWhiteBackgroundAndDoesNotChangeTheOriginal()
            throws Exception {
        var large = VisionThumbnail.normalize(png(2000, 1000, false));
        assertEquals(768, large.width());
        assertEquals(384, large.height());
        assertTrue(large.bytes().length <= 393216);
        assertEquals(large.sha256(), VisionThumbnail.sha256(large.bytes()));
        assertEquals(false, large.metadata().get("exifOrientationApplied"));
        assertEquals(true, large.metadata().get("metadataStripped"));
        var alpha = VisionThumbnail.normalize(png(16, 16, true));
        var decoded = ImageIO.read(new ByteArrayInputStream(alpha.bytes()));
        var color = new Color(decoded.getRGB(8, 8));
        assertTrue(color.getRed() > 245 && color.getGreen() > 245 && color.getBlue() > 245);
        var request = create("vision-original-byte1");
        var task = claim();
        String sourceKey =
                db.queryForObject(
                        "SELECT object_key FROM asset_references WHERE id=?",
                        String.class,
                        reference);
        byte[] original = storage.get(sourceKey);
        var image = vision.image(task.get("id").toString(), task.get("leaseToken").toString());
        assertArrayEquals(original, storage.get(sourceKey));
        assertEquals(request.get("sourceSha256"), VisionThumbnail.sha256(original));
        assertEquals(
                image.sha256(),
                Values.object(
                                vision.get(request.get("id").toString(), "alice")
                                        .get("normalization"))
                        .get("sha256"));
        assertFalse(
                Values.encode(vision.get(request.get("id").toString(), "alice"))
                        .contains(java.util.Base64.getEncoder().encodeToString(image.bytes())));
    }

    @Test
    void referencePolicyAndCurrentRoleApplyToCreationSourceFetchAndUnpublishedResults()
            throws Exception {
        for (String user : List.of("viewer", "reviewer")) {
            mvc.perform(
                            post(createPath())
                                    .with(user(user))
                                    .with(csrf())
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(Values.encode(input("vision-role-test-001"))))
                    .andExpect(status().isForbidden());
        }
        mvc.perform(
                        post(createPath())
                                .with(user("bob"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(Values.encode(input("vision-role-test-001"))))
                .andExpect(status().isNotFound());
        var request = create("vision-access-test01");
        var task = claim();
        restrict("OWNER");
        rejected(
                403,
                () -> vision.image(task.get("id").toString(), task.get("leaseToken").toString()));
        rejected(403, () -> vision.get(request.get("id").toString(), "alice"));
        tasks.cancel(
                task.get("id").toString(),
                "alice"); // Revoking image access must not prevent stopping the cloud task.
        assertEquals(
                "CANCEL_REQUESTED",
                db.queryForObject(
                        "SELECT status FROM task_runs WHERE id=?", String.class, task.get("id")));
    }

    @Test
    void imageFetchAndPublishingRejectChangedContextRemovedImageWrongSourceHashAndRevokedActor()
            throws Exception {
        var request = create("vision-current-test1");
        var task = claim();
        String id = task.get("id").toString(), lease = task.get("leaseToken").toString();
        var image = vision.image(id, lease);
        contexts.edit(asset, version, reference, 1, null, "图片说明改变", null, "alice");
        rejected(409, () -> vision.image(id, lease));
        rejected(409, () -> tasks.completeHarness(id, lease, output(request, image.sha256())));
        assertEquals(
                "RUNNING",
                db.queryForObject("SELECT status FROM task_runs WHERE id=?", String.class, id));
        db.update("UPDATE asset_version_contexts SET revision=1 WHERE asset_version_id=?", version);
        db.update("UPDATE asset_references SET sha256=? WHERE id=?", "0".repeat(64), reference);
        rejected(409, () -> vision.image(id, lease));
        db.update(
                "UPDATE asset_references SET sha256=? WHERE id=?",
                request.get("sourceSha256"),
                reference);
        db.update("UPDATE asset_references SET deleted=true WHERE id=?", reference);
        rejected(404, () -> vision.image(id, lease));
        db.update("UPDATE asset_references SET deleted=false WHERE id=?", reference);
        db.update("UPDATE app_users SET enabled=false WHERE username='alice'");
        rejected(404, () -> vision.image(id, lease));
    }

    @Test
    void completionRequiresExactProvenanceStrictTextSchemaAndAnActuallyRetrievedThumbnail() {
        var request = create("vision-result-test01");
        var task = claim();
        String id = task.get("id").toString(), lease = task.get("leaseToken").toString();
        rejected(400, () -> tasks.completeHarness(id, lease, output(request, "0".repeat(64))));
        var image = vision.image(id, lease);
        for (var change :
                List.of(
                        Map.of("requestId", "other-request"),
                        Map.of("model", "other-model"),
                        Map.of("sourceSha256", "0".repeat(64)),
                        Map.of("normalizedSha256", "0".repeat(64)),
                        Map.of("tools", List.of("shell")))) {
            var result = output(request, image.sha256());
            result.putAll(change);
            rejected(400, () -> tasks.completeHarness(id, lease, result));
        }
        for (Object result :
                List.of(
                        Map.of(
                                "observations",
                                List.of(),
                                "uncertainties",
                                List.of(),
                                "limitations",
                                List.of("限制")),
                        Map.of(
                                "observations",
                                List.of("x".repeat(501)),
                                "uncertainties",
                                List.of(),
                                "limitations",
                                List.of("限制")),
                        Map.of(
                                "observations",
                                List.of("观察"),
                                "uncertainties",
                                List.of(),
                                "limitations",
                                List.of(),
                                "execute",
                                true))) {
            var body = output(request, image.sha256());
            body.put("result", result);
            rejected(400, () -> tasks.completeHarness(id, lease, body));
        }
        tasks.completeHarness(id, lease, output(request, image.sha256()));
        assertEquals("COMPLETED", vision.get(request.get("id").toString(), "alice").get("status"));
        assertEquals(1, contexts.revision(version));
        assertEquals(
                1,
                db.queryForObject(
                        "SELECT COUNT(*) FROM asset_references WHERE deleted=false",
                        Integer.class));
        rejected(409, () -> tasks.completeHarness(id, lease, output(request, image.sha256())));
        assertEquals("READY", flow.detail(asset, "alice").get("status"));
    }

    @Test
    void corruptedInternalPayloadCannotTriggerImageDeliveryOrAChargeableModelCall() {
        create("vision-payload-proof1");
        var task = claim();
        String id = task.get("id").toString(), lease = task.get("leaseToken").toString();
        String original =
                db.queryForObject("SELECT payload FROM task_runs WHERE id=?", String.class, id);
        for (var change :
                List.of(
                        Map.of("projectId", "other"),
                        Map.of("assetId", "other-asset"),
                        Map.of("assetVersionId", "other-version"),
                        Map.of("referenceId", "other-reference"),
                        Map.of("contextRevision", 999),
                        Map.of("consentAt", Instant.now().plusSeconds(20).toString()),
                        Map.of("untrustedControl", true))) {
            var payload = Values.object(original);
            payload.putAll(change);
            db.update("UPDATE task_runs SET payload=? WHERE id=?", Values.encode(payload), id);
            storage.reads = 0;
            rejected(409, () -> vision.image(id, lease));
            assertEquals(
                    0,
                    storage.reads,
                    "Corrupt controls must fail before any image bytes are delivered");
        }
        db.update("UPDATE task_runs SET payload=? WHERE id=?", original, id);
        assertNotNull(vision.image(id, lease));
    }

    @Test
    void completedResultsAreReferenceProtectedInSpecializedAndGenericJobRoutes() throws Exception {
        var request = complete("vision-result-policy1");
        String task = request.get("taskId").toString();
        assertNotNull(tasks.get(task, "viewer").get("result"));
        restrict("VIEWER");
        mvc.perform(get("/api/v1/vision-requests/" + request.get("id")).with(user("viewer")))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/v1/jobs/" + task).with(user("viewer")))
                .andExpect(status().isForbidden());
        var list = tasks.list("viewer", "p", null, "REFERENCE_VISION", 1, 20);
        var item = Values.object(((List<?>) list.get("items")).getFirst());
        assertEquals(true, item.get("resultRestricted"));
        assertNull(item.get("result"));
        assertFalse(item.containsKey("result_json"));
        assertFalse(item.containsKey("resultJson"));
        assertFalse(Values.encode(item).contains("图中可见红色区域"));
    }

    @Test
    void
            applyCreatesOneHumanNoteWithProvenanceAndInvalidatesOldPlansWithoutChangingOriginalImage() {
        var request = complete("vision-apply-test-001");
        var plan = fixture.createDraft(flow.detail(asset, "alice"));
        String sourceHash =
                db.queryForObject(
                        "SELECT sha256 FROM asset_references WHERE id=?", String.class, reference);
        String id = request.get("id").toString(), description = "人工核对：图中红色仅为外观参考，不能据此确定模型尺寸。";
        var applied = vision.apply(id, Map.of("revision", 1, "description", description), "alice");
        String note = applied.get("referenceId").toString();
        assertEquals(2, contexts.revision(version));
        assertEquals("STALE", flow.plan(plan.get("id").toString(), "alice").get("status"));
        var stored =
                db.queryForMap(
                        "SELECT title,description,reference_kind FROM asset_references WHERE id=?",
                        note);
        assertEquals("NOTE", stored.get("reference_kind"));
        assertTrue(stored.get("description").toString().contains(id));
        assertTrue(stored.get("description").toString().contains(sourceHash));
        assertTrue(stored.get("description").toString().contains("proxy/gpt-6.1-sol"));
        assertEquals(
                note,
                vision.apply(id, Map.of("revision", 1, "description", description), "alice")
                        .get("referenceId"));
        assertEquals(2, contexts.revision(version));
        rejected(
                409, () -> vision.apply(id, Map.of("revision", 2, "description", "不同内容"), "alice"));
        assertEquals(
                1,
                db.queryForObject(
                        "SELECT COUNT(*) FROM asset_references WHERE reference_kind='NOTE'",
                        Integer.class));
        assertEquals(
                sourceHash,
                db.queryForObject(
                        "SELECT sha256 FROM asset_references WHERE id=?", String.class, reference));
    }

    @Test
    void applyRejectsStaleContextAndDeletedImageButHistoricalResultsRemainReadable() {
        var request = complete("vision-stale-apply01");
        String id = request.get("id").toString();
        contexts.edit(asset, version, reference, 1, null, "识图后人工改动", null, "alice");
        rejected(
                409,
                () ->
                        vision.apply(
                                id, Map.of("revision", 2, "description", "旧建议不可直接写新上下文"), "alice"));
        assertEquals(false, vision.get(id, "alice").get("applicable"));
        contexts.delete(asset, version, reference, 2, "alice");
        assertNotNull(vision.get(id, "viewer").get("result"));
        assertEquals(1L, vision.list(asset, version, null, 1, 12, "viewer").get("total"));
        assertEquals(1L, vision.list(asset, version, reference, 1, 12, "viewer").get("total"));
        rejected(
                409,
                () ->
                        vision.create(
                                asset,
                                version,
                                reference,
                                Map.of(
                                        "revision",
                                        3,
                                        "consent",
                                        true,
                                        "idempotencyKey",
                                        "vision-deleted-new01",
                                        "expectedProvider",
                                        "proxy",
                                        "expectedModel",
                                        "gpt-6.1-sol"),
                                "alice"));
    }

    @Test
    void queuedCancellationAndExpiredVisionNeverRetryAndDoNotMutateMeshStatus() {
        var queued = create("vision-cancel-queue01");
        tasks.cancel(queued.get("taskId").toString(), "alice");
        assertNull(tasks.claimHarness("h", List.of("REFERENCE_VISION")));
        assertEquals("CANCELLED", vision.get(queued.get("id").toString(), "alice").get("status"));
        var request = create("vision-expire-test01");
        var task = claim();
        db.update(
                "UPDATE task_runs SET lease_until=?,max_attempts=99 WHERE id=?",
                Timestamp.from(Instant.now().minusSeconds(1)),
                task.get("id"));
        tasks.recoverExpired();
        assertEquals("FAILED", vision.get(request.get("id").toString(), "alice").get("status"));
        assertNull(tasks.claimHarness("h", List.of("REFERENCE_VISION")));
        assertEquals("READY", flow.detail(asset, "alice").get("status"));
    }

    @Test
    void archivedProjectsStayReadableButCannotRequestOrApplyAndCrossReferenceBindingsFail() {
        var completed = complete("vision-archive-test1");
        String id = completed.get("id").toString();
        db.update("UPDATE projects SET status='ARCHIVED' WHERE id='p'");
        assertNotNull(vision.get(id, "viewer").get("result"));
        rejected(
                409,
                () -> vision.apply(id, Map.of("revision", 1, "description", "不能写归档项目"), "alice"));
        rejected(409, () -> create("vision-archive-new01"));
        db.update("UPDATE projects SET status='ACTIVE' WHERE id='p'");
        rejected(
                404,
                () ->
                        vision.create(
                                asset,
                                version,
                                "unrelated-reference",
                                input("vision-cross-ref001"),
                                "alice"));
        rejected(404, () -> vision.list(asset, "other-version", null, 1, 12, "alice"));
    }

    @Test
    void featureIsClosedByDefaultAndAConfigurationChangeCannotRetargetAQueuedConsent() {
        var disabled = service(false, false, "proxy", "gpt-6.1-sol");
        assertEquals(false, disabled.capabilities().get("available"));
        rejected(
                503,
                () ->
                        disabled.create(
                                asset,
                                version,
                                reference,
                                input("vision-disabled-test1"),
                                "alice"));
        var unsupported = service(true, true, "deepseek", "gpt-6.1-sol");
        rejected(
                503,
                () ->
                        unsupported.create(
                                asset,
                                version,
                                reference,
                                input("vision-deepseek-test1"),
                                "alice"));
        var unknown = service(true, false, "proxy", "gpt-6.1-sol");
        rejected(
                503,
                () ->
                        unknown.create(
                                asset, version, reference, input("vision-unverified001"), "alice"));
        var modelTooLong = service(true, true, "proxy", "x".repeat(121));
        assertEquals(false, modelTooLong.available());
        var request = create("vision-model-bound01");
        var task = claim();
        var changed = service(true, true, "proxy", "different-model");
        rejected(
                409,
                () ->
                        changed.activeLease(
                                task.get("id").toString(), task.get("leaseToken").toString()));
        assertEquals("gpt-6.1-sol", vision.get(request.get("id").toString(), "alice").get("model"));
    }

    @Test
    void concurrentCreateAndApplyAreIdempotentAtTheDatabaseBoundary() throws Exception {
        var pool = Executors.newFixedThreadPool(3);
        try {
            var attempts = new ArrayList<java.util.concurrent.Future<Map<String, Object>>>();
            for (int count = 0; count < 3; count++)
                attempts.add(pool.submit(() -> create("vision-concurrent001")));
            var ids = new ArrayList<String>();
            for (var result : attempts)
                ids.add(result.get(10, TimeUnit.SECONDS).get("id").toString());
            assertEquals(1, ids.stream().distinct().count());
            var task = claim();
            var image = vision.image(task.get("id").toString(), task.get("leaseToken").toString());
            tasks.completeHarness(
                    task.get("id").toString(),
                    task.get("leaseToken").toString(),
                    output(vision.get(ids.getFirst(), "alice"), image.sha256()));
            attempts.clear();
            for (int count = 0; count < 3; count++)
                attempts.add(
                        pool.submit(
                                () ->
                                        vision.apply(
                                                ids.getFirst(),
                                                Map.of("revision", 1, "description", "已人工核对的外观建议"),
                                                "alice")));
            var notes = new ArrayList<String>();
            for (var result : attempts)
                notes.add(result.get(10, TimeUnit.SECONDS).get("referenceId").toString());
            assertEquals(1, notes.stream().distinct().count());
            assertEquals(2, contexts.revision(version));
            assertEquals(
                    1,
                    db.queryForObject(
                            "SELECT COUNT(*) FROM asset_references WHERE reference_kind='NOTE'",
                            Integer.class));
        } finally {
            pool.shutdownNow();
            assertTrue(pool.awaitTermination(5, TimeUnit.SECONDS));
        }
    }

    @Test
    void zipWithVisionNoteStillRequiresReferenceEvenAfterTheImageIsDetached() throws Exception {
        var request = complete("vision-note-zip-0001");
        vision.apply(
                request.get("id").toString(),
                Map.of("revision", 1, "description", "人工发布为团队可读的图像观察建议"),
                "alice");
        contexts.delete(asset, version, reference, 2, "alice");
        var plan = fixture.createDraft(flow.detail(asset, "alice"));
        var repaired = fixture.finishRepair(plan, fixture.quality());
        var decision =
                flow.decide(
                        asset,
                        repaired.get("outputVersionId").toString(),
                        "ADOPT",
                        "仅验收合成流程",
                        "alice");
        String archive = decision.get("archiveId").toString();
        assertEquals(false, exports.info(archive, "alice").get("includesReferenceImages"));
        assertTrue(
                ((List<?>) exports.info(archive, "alice").get("requiredCategories"))
                        .contains("REFERENCE"));
        restrict("VIEWER");
        rejected(403, () -> exports.build(archive, "viewer"));
        // Explicit human application publishes ordinary project NOTE text; it is not hidden
        // retroactively by the image-byte policy.
        assertTrue(Values.encode(contexts.bundle(asset, version, "viewer")).contains("人工发布为团队可读"));
    }
}
