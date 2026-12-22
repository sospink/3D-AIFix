package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.reform.platform.modules.exhibit.domain.ExhibitScene;
import com.reform.platform.modules.exhibit.dto.ExhibitStageProtocol.*;
import com.reform.platform.modules.exhibit.service.*;
import com.reform.platform.modules.exhibit.vo.ExhibitVersionView;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.web.server.ResponseStatusException;

@SpringBootTest(
        classes = {AifixApplication.class, WorkflowIntegrationTest.Storage.class},
        properties = {
            "EXHIBIT_ENABLED=true",
            "spring.datasource.url=jdbc:h2:mem:aifix_stage;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
            "EXHIBIT_PROJECTS=former-pilot",
            "AI_PROXY_MODEL=test-model",
            "AI_PROXY_BASE_URL=http://127.0.0.1",
            "AI_PROXY_API_KEY=test-value",
            "EXHIBIT_TOKENHUB_KEY=test-value",
            "app.exhibit.tick-ms=3600000"
        })
@ActiveProfiles("test")
class ExhibitStageIntegrationTest {
    @Autowired JdbcTemplate db;
    @Autowired ExhibitStageService stages;
    @Autowired org.springframework.core.env.ConfigurableEnvironment environment;
    @MockitoBean ExhibitService versions;
    @MockitoBean ExhibitDispatcher scheduledDispatcher;
    String version;

    @BeforeEach
    void init() {
        db.update("DELETE FROM exhibit_generation_stages");
        version = UUID.randomUUID().toString();
        var draft =
                new ExhibitVersionView(
                        version,
                        "archive",
                        "stage-test",
                        "candidate",
                        "editor",
                        "资产",
                        "DRAFT",
                        2,
                        "STATIC",
                        null,
                        "/model",
                        null,
                        "/ref",
                        null,
                        false);
        when(versions.get(version, "editor")).thenReturn(draft);
        when(versions.authorizeDraft(version, "editor", 2)).thenReturn(draft);
    }

    Submit request(String kind) {
        return new Submit(2, UUID.randomUUID().toString(), kind, "雨后的庭院", null, true);
    }

    void checkBinding() {
        var check = stages.claim(true);
        assertEquals("CHECKING", check.status);
        stages.checked(check.id, check.leaseToken);
    }

    @Test
    void uncertainProjectKeepsItsDraftLockedWhileAnotherProjectUsesTheOnlySlot() {
        var first = request("REFERENCE");
        var original = stages.submit(version, "editor", first);
        var a = stages.claim(false);
        stages.beforeSubmit(a);
        stages.problem(a, "SUBMISSION_OUTCOME_UNKNOWN", true);
        assertEquals(
                "UNKNOWN", stages.receiptByKey(version, first.idempotencyKey(), "editor").status());
        assertThrows(
                ResponseStatusException.class,
                () -> stages.submit(version, "editor", request("REFERENCE")));
        String other = UUID.randomUUID().toString();
        var draft =
                new ExhibitVersionView(
                        other,
                        "second-archive",
                        "another-project",
                        "candidate",
                        "editor",
                        "展品",
                        "DRAFT",
                        2,
                        "STATIC",
                        null,
                        "/model",
                        null,
                        "/ref",
                        null,
                        false);
        when(versions.get(other, "editor")).thenReturn(draft);
        when(versions.authorizeDraft(other, "editor", 2)).thenReturn(draft);
        var second = stages.submit(other, "editor", request("REFERENCE"));
        assertEquals(second.id(), stages.claim(false).id);
        assertEquals(original.id(), stages.submit(version, "editor", first).id());
        assertNull(stages.receiptByKey(other, first.idempotencyKey(), "editor"));
        var ownDraft = versions.get(version, "editor");
        when(versions.get(version, "viewer")).thenReturn(ownDraft);
        assertThrows(
                ResponseStatusException.class,
                () -> stages.receiptByKey(version, first.idempotencyKey(), "viewer"));
    }

    @Test
    void concurrentTabRequestsResolveOnlyTheirOwnReceipts() throws Exception {
        var first = request("REFERENCE");
        var second = request("REFERENCE");
        var start = new java.util.concurrent.CountDownLatch(1);
        try (var executor = java.util.concurrent.Executors.newFixedThreadPool(2)) {
            var submitted =
                    java.util.stream.Stream.of(first, second)
                            .map(
                                    command ->
                                            executor.submit(
                                                    () -> {
                                                        start.await();
                                                        try {
                                                            return stages.submit(
                                                                            version, "editor",
                                                                            command)
                                                                    .id();
                                                        } catch (ResponseStatusException e) {
                                                            assertEquals(
                                                                    409, e.getStatusCode().value());
                                                            return "";
                                                        }
                                                    }))
                            .toList();
            start.countDown();
            var left = submitted.get(0).get(10, java.util.concurrent.TimeUnit.SECONDS);
            var right = submitted.get(1).get(10, java.util.concurrent.TimeUnit.SECONDS);
            assertNotEquals(left.isEmpty(), right.isEmpty());
            var winner = left.isEmpty() ? second : first;
            var loser = left.isEmpty() ? first : second;
            var receipt = stages.receiptByKey(version, winner.idempotencyKey(), "editor");
            assertEquals(left + right, receipt.id());
            assertNull(stages.receiptByKey(version, loser.idempotencyKey(), "editor"));
            assertEquals(receipt.id(), stages.submit(version, "editor", winner).id());
            assertEquals(1, stages.list(version, "editor").size());
        }
    }

    @Test
    void historyAndScenePagesDoNotDisplaceTheActiveStageOrPinnedReceipt() {
        var pinned = stages.submit(version, "editor", request("SCENE"));
        var scene =
                new ExhibitScene(
                        "庭院",
                        "#223344",
                        "#aabbcc",
                        "#ddeeff",
                        0.5,
                        List.of(new ExhibitScene.Prop("rock", 3., 2., .5, .7, 1., 0., "#aaaaaa")),
                        null,
                        null,
                        null);
        for (int i = 0; i < 12; i++) {
            var stage =
                    i == 0
                            ? pinned
                            : stages.submit(
                                    version, "editor", request(i % 2 == 0 ? "SCENE" : "REFERENCE"));
            db.update(
                    "UPDATE exhibit_generation_stages SET status='SUCCEEDED',scene_json=? WHERE id=?",
                    i % 2 == 0 ? com.reform.platform.common.Values.encode(scene) : null,
                    stage.id());
        }
        var active = stages.submit(version, "editor", request("MOTION"));
        var page = stages.page(version, "editor", 2, 5, false);
        assertEquals(13, page.total());
        assertEquals(5, page.items().size());
        assertEquals(6, stages.page(version, "editor", 2, 4, true).total());
        assertEquals(2, stages.page(version, "editor", 2, 4, true).items().size());
        var data = stages.activity(version, "editor", List.of(pinned.id()));
        assertTrue(data.stream().anyMatch(s -> s.id().equals(pinned.id())));
        assertTrue(data.stream().anyMatch(s -> s.id().equals(active.id())));
        assertThrows(
                ResponseStatusException.class, () -> stages.page(version, "editor", 1, 101, false));
    }

    @Test
    void samePaidRequestHasOneRowAndExpiredSubmitNeedsReconciliation() {
        var cmd = request("MOTION");
        var created = stages.submit(version, "editor", cmd);
        assertEquals(created.id(), stages.submit(version, "editor", cmd).id());
        assertThrows(
                ResponseStatusException.class,
                () -> stages.submit(version, "editor", request("MOTION")));
        checkBinding();
        var claim = stages.claim(false);
        assertEquals("PREPARING", claim.status);
        stages.beforeSubmit(claim);
        db.update(
                "UPDATE exhibit_generation_stages SET due_at=? WHERE id=?",
                java.sql.Timestamp.from(java.time.Instant.now().minusSeconds(60)),
                claim.id);
        assertNull(stages.claim(false));
        assertEquals("UNKNOWN", stages.list(version, "editor").getFirst().status());
        assertFalse(stages.list(version, "editor").getFirst().resumable());
        assertNull(stages.claim(false));
        assertThrows(
                ResponseStatusException.class,
                () -> stages.submit(version, "editor", request("MOTION")));
        stages.cancel(version, claim.id, "editor", new Revision(2));
        assertEquals("CANCELLED", stages.list(version, "editor").getFirst().status());
    }

    @Test
    void interruptedTransferResumesFromSameReceiptAndCancellationRefusesLateWorker() {
        var cmd = request("MOTION");
        stages.submit(version, "editor", cmd);
        checkBinding();
        var first = stages.claim(false);
        stages.beforeSubmit(first);
        stages.receipt(first, new ExhibitProvider.Answer("1234567890", null, null));
        db.update(
                "UPDATE exhibit_generation_stages SET due_at=? WHERE id=?",
                java.sql.Timestamp.from(java.time.Instant.now().minusSeconds(60)),
                first.id);
        var poll = stages.claim(false);
        assertEquals("POLLING", poll.status);
        assertEquals("1234567890", poll.providerId);
        stages.receipt(
                poll,
                new ExhibitProvider.Answer(
                        poll.providerId,
                        "https://assets.cos.ap-guangzhou.myqcloud.com/motion",
                        null));
        var transfer = stages.claim(false);
        assertEquals("TRANSFERRING", transfer.status);
        stages.problem(transfer, "TRANSFER_HTTP_503", false);
        assertTrue(stages.list(version, "editor").getFirst().resumable());
        stages.resume(version, first.id, "editor", new Revision(2));
        var resumed = stages.claim(false);
        assertEquals(transfer.providerId, resumed.providerId);
        assertEquals(transfer.receipt, resumed.receipt);
        byte[] fbx = new byte[64];
        var magic = "Kaydara FBX Binary".getBytes();
        System.arraycopy(magic, 0, fbx, 0, magic.length);
        stages.persistMotion(resumed, fbx);
        var worker = stages.claim(true);
        assertNotNull(worker);
        assertArrayEquals(fbx, stages.workerInput(worker.id, worker.leaseToken, "FBX"));
        db.update(
                "UPDATE exhibit_generation_stages SET motion_sha256=? WHERE id=?",
                "0".repeat(64),
                worker.id);
        assertThrows(
                ResponseStatusException.class,
                () -> stages.workerInput(worker.id, worker.leaseToken, "FBX"));
        stages.workerHeartbeat(worker.id, worker.leaseToken);
        stages.cancel(version, worker.id, "editor", new Revision(2));
        assertThrows(ResponseStatusException.class, () -> stages.complete(worker, new byte[32]));
        verify(versions, never())
                .attachGenerated(anyString(), anyString(), anyInt(), anyString(), any());
    }

    @Test
    void restartedPreflightRejectsRetiredLeaseAndIncompatibleAppearanceBeforeCharging() {
        stages.submit(version, "editor", request("MOTION"));
        var old = stages.claim(true);
        assertNull(stages.claim(false));
        db.update(
                "UPDATE exhibit_generation_stages SET due_at=? WHERE id=?",
                java.sql.Timestamp.from(java.time.Instant.now().minusSeconds(60)),
                old.id);
        var next = stages.claim(true);
        assertNotEquals(old.leaseToken, next.leaseToken);
        assertThrows(ResponseStatusException.class, () -> stages.checked(old.id, old.leaseToken));
        stages.problem(next, "MOTION_EXHIBIT_MOTION_TOPOLOGY_MISMATCH", false);
        assertNull(stages.claim(false));
        var rejected = stages.list(version, "editor").getFirst();
        assertEquals("FAILED", rejected.status());
        assertNull(rejected.providerId());
        assertFalse(rejected.resumable());
    }

    @Test
    void sharedQuotaReleasesOnlyUnsubmittedTerminalWorkAndPreservesRetrieval() {
        var request = request("MOTION");
        var motion = stages.submit(version, "editor", request);
        assertEquals(1, stages.quota(version, "editor").used());
        var check = stages.claim(true);
        stages.problem(check, "BINDING_REQUIRED", false);
        assertEquals(0, stages.quota(version, "editor").used());
        assertEquals(motion.id(), stages.submit(version, "editor", request).id());
        var reference = stages.submit(version, "editor", request("REFERENCE"));
        stages.cancel(version, reference.id(), "editor", new Revision(2));
        assertEquals(0, stages.quota(version, "editor").used());
        var retry = request("REFERENCE");
        var uncertain = stages.submit(version, "editor", retry);
        var submission = stages.claim(false);
        stages.beforeSubmit(submission);
        stages.problem(submission, "SUBMISSION_OUTCOME_UNKNOWN", true);
        var quota = stages.quota(version, "editor");
        assertEquals(1, quota.used());
        assertNull(quota.limit());
        assertEquals(
                java.time.LocalTime.MIDNIGHT,
                quota.resetsAt().atZone(java.time.ZoneId.of("Asia/Shanghai")).toLocalTime());
        stages.cancel(version, uncertain.id(), "editor", new Revision(2));
        assertEquals(1, stages.quota(version, "editor").used());
        assertEquals(uncertain.id(), stages.submit(version, "editor", retry).id());
    }

    @Test
    void usageAboveTenAcceptsANewRequestAndKeepsReplaysIdempotent() {
        var request = request("REFERENCE");
        var record = stages.submit(version, "editor", request);
        db.update(
                "UPDATE exhibit_generation_stages SET status='SUCCEEDED' WHERE id=?", record.id());
        for (int i = 0; i < 9; i++) {
            var other = stages.submit(version, "editor", request("REFERENCE"));
            db.update(
                    "UPDATE exhibit_generation_stages SET status='SUCCEEDED',actor='other' WHERE id=?",
                    other.id());
        }
        var quota = stages.quota(version, "editor");
        assertEquals(10, quota.used());
        assertEquals(1, quota.personalUsed());
        assertEquals(record.id(), stages.submit(version, "editor", request).id());
        var eleventh = request("REFERENCE");
        var accepted = stages.submit(version, "editor", eleventh);
        assertEquals("QUEUED", accepted.status());
        assertEquals(accepted.id(), stages.submit(version, "editor", eleventh).id());
        assertEquals(11, stages.quota(version, "editor").used());
        assertNull(stages.quota(version, "editor").limit());
    }

    @Test
    void providerRateLimitEndsSubmittedRequestWithoutRepeatOrReconciliation() {
        stages.submit(version, "editor", request("REFERENCE"));
        var r = stages.claim(false);
        stages.beforeSubmit(r);
        stages.problem(r, "PROVIDER_RATE_LIMITED", true);
        assertNull(stages.claim(false));
        var limited = stages.list(version, "editor").getFirst();
        assertEquals("FAILED", limited.status());
        assertFalse(limited.resumable());
    }

    @Test
    void disablingServiceTerminatesOnlyUnsentWorkAndReportsConfigurationConflict() {
        stages.submit(version, "editor", request("MOTION"));
        var sources = environment.getPropertySources();
        sources.addFirst(
                new org.springframework.core.env.MapPropertySource(
                        "disabled", java.util.Map.of("EXHIBIT_ENABLED", "false")));
        try {
            assertNull(stages.claim(false));
            var failed = stages.list(version, "editor").getFirst();
            assertEquals("FAILED", failed.status());
            assertEquals("GENERATION_SERVICE_DISABLED", failed.errorCode());
            var ex =
                    assertThrows(
                            ResponseStatusException.class,
                            () -> stages.submit(version, "editor", request("MOTION")));
            assertEquals(409, ex.getStatusCode().value());
            assertTrue(ex.getReason().contains("服务已关闭"));
        } finally {
            sources.remove("disabled");
        }
        var missing =
                assertThrows(
                        ResponseStatusException.class,
                        () -> stages.submit(version, "editor", request("TEXTURE")));
        assertEquals(409, missing.getStatusCode().value());
        assertTrue(missing.getReason().contains("EXHIBIT_COS_"));
    }

    @Test
    void disabledServicePausesKnownTicketAndBlocksNewCallsUntilEnabled() {
        stages.submit(version, "editor", request("REFERENCE"));
        var stage = stages.claim(false);
        stages.beforeSubmit(stage);
        stages.receipt(
                stage, new ExhibitProvider.Answer("1234", "https://x.myqcloud.com/file", null));
        var sources = environment.getPropertySources();
        sources.addFirst(
                new org.springframework.core.env.MapPropertySource(
                        "pause-test", java.util.Map.of("EXHIBIT_ENABLED", "false")));
        try {
            assertNull(stages.claim(false));
            assertThrows(
                    ResponseStatusException.class,
                    () -> stages.submit(version, "editor", request("REFERENCE")));
            assertEquals("TRANSFERRING", stages.list(version, "editor").getFirst().status());
        } finally {
            sources.remove("pause-test");
        }
        var after = stages.claim(false);
        assertEquals(stage.id, after.id);
        assertEquals("1234", after.providerId);
        assertEquals("TRANSFERRING", after.status);
    }

    @Test
    void cloudSceneSavedAsOptionUntilExplicitlySelected() {
        stages.submit(version, "editor", request("SCENE"));
        var job = stages.claim(false);
        stages.beforeSubmit(job);
        var scene =
                new ExhibitScene(
                        "示例庭院",
                        "#ffffff",
                        "#ffffff",
                        "#aaaaaa",
                        .3,
                        List.of(new ExhibitScene.Prop("rock", 3., 2., .5, .7, 1., 0., "#aaaaaa")),
                        null,
                        null,
                        null);
        stages.receipt(job, new ExhibitProvider.Answer("scene-id", null, scene));
        var item = stages.list(version, "editor").getFirst();
        assertEquals("SUCCEEDED", item.status());
        assertEquals(scene, item.scene());
        verify(versions, never()).applyScene(anyString(), anyString(), anyInt(), any());
    }
}
