package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.reform.platform.common.Values;
import com.reform.platform.infrastructure.storage.ObjectStorageService;
import com.reform.platform.modules.upload.service.UploadSessionService;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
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
import org.springframework.web.server.ResponseStatusException;

@SpringBootTest(classes = {AifixApplication.class, WorkflowIntegrationTest.Storage.class})
@AutoConfigureMockMvc
@ActiveProfiles("test")
class UploadSessionIntegrationTest {
    @Autowired UploadSessionService uploads;
    @Autowired JdbcTemplate db;
    @Autowired MockMvc mvc;
    @Autowired ObjectStorageService storage;
    @Autowired org.springframework.transaction.PlatformTransactionManager transactions;
    final String base = "/api/v1/upload-sessions";

    @BeforeEach
    void setup() {
        TestFixtures.reset(db);
        db.update(
                "INSERT INTO projects(id,owner_username,name,description,created_at) VALUES('p','alice','Upload project','',CURRENT_TIMESTAMP)");
        db.update(
                "INSERT INTO projects(id,owner_username,name,description,created_at) VALUES('other','bob','Other project','',CURRENT_TIMESTAMP)");
        for (String role : List.of("EDITOR", "REVIEWER", "VIEWER"))
            db.update(
                    "INSERT INTO project_members(project_id,username,member_role) VALUES('p',?,?)",
                    role.toLowerCase(),
                    role);
    }

    static String hash(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (Exception error) {
            throw new IllegalStateException(error);
        }
    }

    Map<String, Object> metadata(byte[] bytes, String key) {
        return new LinkedHashMap<>(
                Map.of(
                        "projectId",
                        "p",
                        "name",
                        "实际上传模型",
                        "filename",
                        "lid.obj",
                        "sizeBytes",
                        bytes.length,
                        "sha256",
                        hash(bytes),
                        "units",
                        "mm",
                        "upAxis",
                        "Y",
                        "idempotencyKey",
                        key));
    }

    Map<String, Object> create(byte[] bytes, String key) {
        return uploads.create(metadata(bytes, key), "alice");
    }

    Map<String, Object> chunk(String id, int index, byte[] bytes) {
        return uploads.chunk(
                id,
                index,
                hash(bytes),
                new MockMultipartFile("file", "chunk", "application/octet-stream", bytes),
                "alice");
    }

    static void assertStatus(int expected, org.junit.jupiter.api.function.Executable action) {
        var error = assertThrows(ResponseStatusException.class, action);
        assertEquals(expected, error.getStatusCode().value(), error.getReason());
    }

    @Test
    void finishedChunkCannotReclaimAnotherRequestsFreshWaitingIntent() {
        byte[] bytes = WorkflowIntegrationTest.OBJ;
        String id = create(bytes, "upload-intent-live-01").get("id").toString();
        String waiting = "upload-staging/" + id + "/waiting-request";
        db.update(
                "INSERT INTO upload_staging_objects(object_key,session_id,created_at) VALUES(?,?,?)",
                waiting,
                id,
                Timestamp.from(Instant.now()));
        chunk(id, 0, bytes);
        assertEquals(
                1,
                db.queryForObject(
                        "SELECT COUNT(*) FROM upload_staging_objects WHERE object_key=?",
                        Integer.class,
                        waiting));
        uploads.cleanupExpired();
        assertEquals(
                1,
                db.queryForObject(
                        "SELECT COUNT(*) FROM upload_staging_objects WHERE object_key=?",
                        Integer.class,
                        waiting));
        assertEquals(
                0,
                db.queryForObject(
                        "SELECT COUNT(*) FROM upload_session_chunks c LEFT JOIN upload_staging_objects s ON s.object_key=c.object_key WHERE c.session_id=? AND s.object_key IS NULL",
                        Integer.class,
                        id));
    }

    @Test
    void reclaimedIntentWhileWaitingForProjectLockCannotWriteAnUnrecoverableObject()
            throws Exception {
        byte[] bytes = WorkflowIntegrationTest.OBJ;
        String id = create(bytes, "upload-intent-reap-01").get("id").toString();
        var locked = new java.util.concurrent.CountDownLatch(1);
        var release = new java.util.concurrent.CountDownLatch(1);
        var pool = Executors.newFixedThreadPool(2);
        try {
            var holder =
                    pool.submit(
                            () ->
                                    new org.springframework.transaction.support.TransactionTemplate(
                                                    transactions)
                                            .executeWithoutResult(
                                                    tx -> {
                                                        db.queryForList(
                                                                "SELECT id FROM projects WHERE id='p' FOR UPDATE");
                                                        locked.countDown();
                                                        try {
                                                            assertTrue(
                                                                    release.await(
                                                                            10, TimeUnit.SECONDS));
                                                        } catch (InterruptedException error) {
                                                            Thread.currentThread().interrupt();
                                                            throw new IllegalStateException(error);
                                                        }
                                                    }));
            assertTrue(locked.await(5, TimeUnit.SECONDS));
            var waiting =
                    pool.submit(
                            () -> {
                                try {
                                    chunk(id, 0, bytes);
                                    return 200;
                                } catch (ResponseStatusException error) {
                                    return error.getStatusCode().value();
                                }
                            });
            long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
            while (db.queryForObject(
                                    "SELECT COUNT(*) FROM upload_staging_objects WHERE session_id=?",
                                    Integer.class,
                                    id)
                            == 0
                    && System.nanoTime() < deadline) Thread.sleep(10);
            assertEquals(
                    1,
                    db.queryForObject(
                            "SELECT COUNT(*) FROM upload_staging_objects WHERE session_id=?",
                            Integer.class,
                            id));
            // Emulate a periodic reaper reclaiming a stale intent before this request owns the
            // project lock.
            db.update("DELETE FROM upload_staging_objects WHERE session_id=?", id);
            release.countDown();
            holder.get(5, TimeUnit.SECONDS);
            assertEquals(409, waiting.get(5, TimeUnit.SECONDS));
            assertEquals(
                    0,
                    db.queryForObject(
                            "SELECT COUNT(*) FROM upload_session_chunks WHERE session_id=?",
                            Integer.class,
                            id));
            assertEquals(0, db.queryForObject("SELECT COUNT(*) FROM assets", Integer.class));
            // Same chunk remains safely retryable with a fresh, durable intent.
            chunk(id, 0, bytes);
            assertEquals(
                    1,
                    db.queryForObject(
                            "SELECT COUNT(*) FROM upload_session_chunks WHERE session_id=?",
                            Integer.class,
                            id));
        } finally {
            release.countDown();
            pool.shutdownNow();
            assertTrue(pool.awaitTermination(5, TimeUnit.SECONDS));
        }
    }

    @Test
    void resumeOutOfOrderPartsAssemblesOneAssetAndCleansStagingOnly() {
        byte[] bytes = new byte[UploadSessionService.CHUNK_BYTES + 123];
        Arrays.fill(bytes, (byte) ' ');
        System.arraycopy(
                WorkflowIntegrationTest.OBJ, 0, bytes, 0, WorkflowIntegrationTest.OBJ.length);
        var created = create(bytes, "upload-resume-test-0001");
        String id = created.get("id").toString();
        assertEquals(2, created.get("chunkCount"));
        assertEquals(UploadSessionService.CHUNK_BYTES, created.get("chunkSizeBytes"));
        var tail =
                chunk(
                        id,
                        1,
                        Arrays.copyOfRange(bytes, UploadSessionService.CHUNK_BYTES, bytes.length));
        assertEquals(123L, tail.get("uploadedBytes"));
        var reloaded = uploads.get(id, "alice");
        assertEquals(1, ((List<?>) reloaded.get("uploadedChunks")).size());
        assertStatus(409, () -> uploads.complete(id, "alice"));
        chunk(id, 0, Arrays.copyOfRange(bytes, 0, UploadSessionService.CHUNK_BYTES));
        var keys =
                db.queryForList(
                        "SELECT object_key FROM upload_session_chunks WHERE session_id=?",
                        String.class,
                        id);
        var asset = uploads.complete(id, "alice");
        String assetId = asset.get("id").toString();
        assertEquals(assetId, uploads.complete(id, "alice").get("id"));
        assertEquals(1, db.queryForObject("SELECT COUNT(*) FROM assets", Integer.class));
        assertEquals(
                1,
                db.queryForObject(
                        "SELECT COUNT(*) FROM task_runs WHERE task_type='ANALYZE_MODEL'",
                        Integer.class));
        var source = db.queryForMap("SELECT * FROM asset_files WHERE asset_id=?", assetId);
        assertEquals(hash(bytes), source.get("sha256"));
        assertArrayEquals(bytes, storage.get(source.get("object_key").toString()));
        assertEquals(
                true,
                db.queryForObject(
                        "SELECT cleanup_pending FROM upload_sessions WHERE id=?",
                        Boolean.class,
                        id));
        uploads.cleanupExpired();
        for (String key : keys)
            assertThrows(
                    NullPointerException.class,
                    () -> storage.get(key),
                    "Only staging objects should be removed");
        var done = uploads.get(id, "alice");
        assertEquals("COMPLETED", done.get("status"));
        assertEquals((long) bytes.length, done.get("uploadedBytes"));
        assertEquals(
                false,
                db.queryForObject(
                        "SELECT cleanup_pending FROM upload_sessions WHERE id=?",
                        Boolean.class,
                        id));
        assertEquals(
                0, db.queryForObject("SELECT COUNT(*) FROM upload_staging_objects", Integer.class));
        Instant.parse(done.get("expiresAt").toString());
    }

    @Test
    void creationIsIdempotentButDifferentMetadataCannotReuseKeyAndCancelledKeyNeverRevives() {
        byte[] bytes = WorkflowIntegrationTest.OBJ;
        String key = "upload-idempotency-0001";
        var created = create(bytes, key);
        String id = created.get("id").toString();
        assertEquals(id, create(bytes, key).get("id"));
        var changed = metadata(bytes, key);
        changed.put("name", "另一个名字");
        assertStatus(409, () -> uploads.create(changed, "alice"));
        assertEquals(1, db.queryForObject("SELECT COUNT(*) FROM upload_sessions", Integer.class));
        uploads.cancel(id, "alice");
        uploads.cancel(id, "alice");
        assertEquals("CANCELLED", create(bytes, key).get("status"));
        assertStatus(409, () -> chunk(id, 0, bytes));
        assertEquals(
                1,
                db.queryForObject(
                        "SELECT COUNT(*) FROM audit_events WHERE action_name='UPLOAD_SESSION_CANCELLED'",
                        Integer.class));
    }

    @Test
    void chunkRetriesAreIdempotentAndAllIntegrityErrorsLeaveRegisteredDataUntouched() {
        byte[] bytes = WorkflowIntegrationTest.OBJ;
        String id = create(bytes, "upload-integrity-0001").get("id").toString();
        chunk(id, 0, bytes);
        chunk(id, 0, bytes);
        assertEquals(
                1, db.queryForObject("SELECT COUNT(*) FROM upload_session_chunks", Integer.class));
        assertStatus(400, () -> chunk(id, -1, bytes));
        assertStatus(400, () -> chunk(id, 1, bytes));
        assertStatus(400, () -> chunk(id, 0, new byte[] {1}));
        assertStatus(
                400,
                () ->
                        uploads.chunk(
                                id,
                                0,
                                "0".repeat(64),
                                new MockMultipartFile("file", bytes),
                                "alice"));
        byte[] changed = bytes.clone();
        changed[2] = '1';
        assertStatus(409, () -> chunk(id, 0, changed));
        assertEquals(
                hash(bytes),
                ((Map<?, ?>) ((List<?>) uploads.get(id, "alice").get("uploadedChunks")).getFirst())
                        .get("sha256"));
        var asset = uploads.complete(id, "alice");
        assertNotNull(asset.get("id"));
        assertStatus(409, () -> uploads.cancel(id, "alice"));
        assertStatus(409, () -> chunk(id, 0, bytes));
    }

    @Test
    void sessionOwnerIsRequiredEvenForAdminAndMembershipRevocationTakesImmediateEffect()
            throws Exception {
        byte[] bytes = WorkflowIntegrationTest.OBJ;
        String id = create(bytes, "upload-owner-test-0001").get("id").toString();
        for (String user : List.of("bob", "editor", "viewer", "admin")) {
            mvc.perform(get(base + "/" + id).with(user(user))).andExpect(status().isNotFound());
            mvc.perform(post(base + "/" + id + "/complete").with(user(user)).with(csrf()))
                    .andExpect(status().isNotFound());
            mvc.perform(delete(base + "/" + id).with(user(user)).with(csrf()))
                    .andExpect(status().isNotFound());
        }
        var meta = metadata(bytes, "upload-editor-test-001");
        String editor = uploads.create(meta, "editor").get("id").toString();
        db.update("DELETE FROM project_members WHERE project_id='p' AND username='editor'");
        mvc.perform(get(base + "/" + editor).with(user("editor"))).andExpect(status().isNotFound());
        mvc.perform(get(base).with(user("editor")).param("projectId", "p"))
                .andExpect(status().isNotFound());
        mvc.perform(get(base)).andExpect(status().isUnauthorized());
        mvc.perform(
                        post(base)
                                .with(user("alice"))
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(Values.encode(meta)))
                .andExpect(status().isForbidden());
    }

    @Test
    void archiveRefusesAllUnfinishedWritesButCompletedResultCanBeReadWithoutNewAsset()
            throws Exception {
        byte[] bytes = WorkflowIntegrationTest.OBJ;
        String done = create(bytes, "upload-archive-done01").get("id").toString();
        chunk(done, 0, bytes);
        var asset = uploads.complete(done, "alice");
        String pending = create(bytes, "upload-archive-open01").get("id").toString();
        db.update("UPDATE projects SET status='ARCHIVED' WHERE id='p'");
        assertEquals("OPEN", uploads.get(pending, "alice").get("status"));
        assertStatus(409, () -> chunk(pending, 0, bytes));
        assertStatus(409, () -> uploads.complete(pending, "alice"));
        assertStatus(409, () -> uploads.cancel(pending, "alice"));
        assertStatus(409, () -> create(bytes, "upload-archive-new001"));
        assertEquals(asset.get("id"), uploads.complete(done, "alice").get("id"));
        assertEquals(1, db.queryForObject("SELECT COUNT(*) FROM assets", Integer.class));
        db.update("UPDATE projects SET status='ACTIVE' WHERE id='p'");
        chunk(pending, 0, bytes);
        assertNotNull(uploads.complete(pending, "alice").get("id"));
    }

    @Test
    void malformedCreationIsRejectedBeforePersistenceAndReadOnlyRolesCannotCreate()
            throws Exception {
        var valid = metadata(WorkflowIntegrationTest.OBJ, "upload-invalid-test01");
        for (Object number : List.of("40", 1.0, true, -1, 0, UploadSessionService.MAX_BYTES + 1)) {
            var body = new LinkedHashMap<>(valid);
            body.put("sizeBytes", number);
            mvc.perform(
                            post(base)
                                    .with(user("alice"))
                                    .with(csrf())
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(Values.encode(body)))
                    .andExpect(status().is(number instanceof Long ? 413 : 400));
        }
        for (var change :
                List.of(
                        Map.of("filename", "../../secret.obj"),
                        Map.of("filename", "scan.exe"),
                        Map.of("sha256", "no"),
                        Map.of("units", "inch"),
                        Map.of("upAxis", "X"),
                        Map.of("idempotencyKey", "short"),
                        Map.of("name", " "),
                        Map.of("other", "field"))) {
            var body = new LinkedHashMap<>(valid);
            body.putAll(change);
            mvc.perform(
                            post(base)
                                    .with(user("alice"))
                                    .with(csrf())
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(Values.encode(body)))
                    .andExpect(status().isBadRequest());
        }
        for (String reader : List.of("viewer", "reviewer")) {
            mvc.perform(
                            post(base)
                                    .with(user(reader))
                                    .with(csrf())
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(Values.encode(valid)))
                    .andExpect(status().isForbidden());
        }
        assertEquals(0, db.queryForObject("SELECT COUNT(*) FROM upload_sessions", Integer.class));
    }

    @Test
    void listIsOwnProjectScopedPagedAndStrictAboutStatus() throws Exception {
        String first =
                create(WorkflowIntegrationTest.OBJ, "upload-list-test-0001").get("id").toString();
        create(WorkflowIntegrationTest.OBJ, "upload-list-test-0002");
        uploads.cancel(first, "alice");
        mvc.perform(
                        get(base)
                                .with(user("alice"))
                                .param("projectId", "p")
                                .param("status", "OPEN")
                                .param("size", "1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(1))
                .andExpect(jsonPath("$.data.items.length()").value(1));
        mvc.perform(get(base).with(user("editor")).param("projectId", "p"))
                .andExpect(jsonPath("$.data.total").value(0));
        mvc.perform(get(base).with(user("bob")).param("projectId", "other"))
                .andExpect(jsonPath("$.data.total").value(0));
        mvc.perform(get(base).with(user("bob")).param("projectId", "p"))
                .andExpect(status().isNotFound());
        for (String status : List.of("open", "FAILED", ""))
            mvc.perform(
                            get(base)
                                    .with(user("alice"))
                                    .param("projectId", "p")
                                    .param("status", status))
                    .andExpect(status().isBadRequest());
        mvc.perform(get(base).with(user("alice")).param("projectId", "p").param("page", "0"))
                .andExpect(status().isBadRequest());
        mvc.perform(get(base).with(user("alice")).param("projectId", "p").param("size", "101"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void expiredSessionsKeepMetadataAndAuditWhileTheirObjectsAreEventuallyRemoved() {
        byte[] bytes = WorkflowIntegrationTest.OBJ;
        String id = create(bytes, "upload-expired-test01").get("id").toString();
        chunk(id, 0, bytes);
        String key =
                db.queryForObject(
                        "SELECT object_key FROM upload_session_chunks WHERE session_id=?",
                        String.class,
                        id);
        db.update(
                "UPDATE upload_sessions SET expires_at=? WHERE id=?",
                Timestamp.from(Instant.now().minusSeconds(1)),
                id);
        assertEquals("EXPIRED", uploads.get(id, "alice").get("status"));
        assertStatus(409, () -> chunk(id, 0, bytes));
        uploads.cleanupExpired();
        assertEquals("EXPIRED", uploads.get(id, "alice").get("status"));
        assertThrows(NullPointerException.class, () -> storage.get(key));
        assertEquals(
                1,
                db.queryForObject(
                        "SELECT COUNT(*) FROM audit_events WHERE resource_id=? AND action_name='UPLOAD_SESSION_EXPIRED'",
                        Integer.class,
                        id));
        assertEquals("EXPIRED", create(bytes, "upload-expired-test01").get("status"));
        uploads.cancel(id, "alice");
    }

    @Test
    void incompleteOrWholeFileHashMismatchNeverPublishesAnAsset() {
        byte[] bytes = WorkflowIntegrationTest.OBJ;
        String missing = create(bytes, "upload-missing-test01").get("id").toString();
        assertStatus(409, () -> uploads.complete(missing, "alice"));
        var wrong = metadata(bytes, "upload-wrong-hash0001");
        wrong.put("sha256", "0".repeat(64));
        String mismatch = uploads.create(wrong, "alice").get("id").toString();
        chunk(mismatch, 0, bytes);
        assertStatus(400, () -> uploads.complete(mismatch, "alice"));
        byte[] invalid = "This is not a model".getBytes(StandardCharsets.UTF_8);
        String malformed = create(invalid, "upload-invalid-obj001").get("id").toString();
        chunk(malformed, 0, invalid);
        assertStatus(400, () -> uploads.complete(malformed, "alice"));
        assertEquals(0, db.queryForObject("SELECT COUNT(*) FROM assets", Integer.class));
        assertEquals("OPEN", uploads.get(mismatch, "alice").get("status"));
        assertEquals("OPEN", uploads.get(malformed, "alice").get("status"));
        assertEquals(
                2,
                db.queryForObject("SELECT COUNT(*) FROM upload_session_chunks", Integer.class),
                "Failed finalization must retain resumable registered chunks");
    }

    @Test
    void durableOrphanCleanupNeverDeletesCommittedChunksFromAnOpenSession() {
        byte[] bytes = WorkflowIntegrationTest.OBJ;
        String id = create(bytes, "upload-orphan-test001").get("id").toString();
        chunk(id, 0, bytes);
        String registered =
                db.queryForObject(
                        "SELECT object_key FROM upload_session_chunks WHERE session_id=?",
                        String.class,
                        id);
        String orphan = "upload-staging/" + id + "/interrupted-put";
        storage.put(orphan, new byte[] {1, 2, 3}, "application/octet-stream");
        db.update(
                "INSERT INTO upload_staging_objects(object_key,session_id,created_at) VALUES(?,?,?)",
                orphan,
                id,
                Timestamp.from(Instant.now().minusSeconds(120)));
        uploads.cleanupExpired();
        assertThrows(NullPointerException.class, () -> storage.get(orphan));
        assertArrayEquals(bytes, storage.get(registered));
        assertEquals("OPEN", uploads.get(id, "alice").get("status"));
        assertEquals(
                1,
                db.queryForObject(
                        "SELECT COUNT(*) FROM upload_staging_objects WHERE session_id=?",
                        Integer.class,
                        id));
        assertNotNull(uploads.complete(id, "alice").get("id"));
    }

    @Test
    void concurrentCompletionAndCreationHaveExactlyOnePersistedResult() throws Exception {
        byte[] bytes = WorkflowIntegrationTest.OBJ;
        var pool = Executors.newFixedThreadPool(4);
        try {
            var created = new ArrayList<java.util.concurrent.Future<Map<String, Object>>>();
            for (int i = 0; i < 4; i++)
                created.add(pool.submit(() -> create(bytes, "upload-race-create01")));
            var ids = new ArrayList<String>();
            for (var result : created)
                ids.add(result.get(10, TimeUnit.SECONDS).get("id").toString());
            assertEquals(1, ids.stream().distinct().count());
            String id = ids.getFirst();
            chunk(id, 0, bytes);
            var completed = new ArrayList<java.util.concurrent.Future<Map<String, Object>>>();
            for (int i = 0; i < 4; i++)
                completed.add(pool.submit(() -> uploads.complete(id, "alice")));
            var assets = new ArrayList<String>();
            for (var result : completed)
                assets.add(result.get(10, TimeUnit.SECONDS).get("id").toString());
            assertEquals(1, assets.stream().distinct().count());
            assertEquals(
                    1,
                    db.queryForObject(
                            "SELECT COUNT(*) FROM task_runs WHERE task_type='ANALYZE_MODEL'",
                            Integer.class));
            assertEquals(
                    1,
                    db.queryForObject(
                            "SELECT COUNT(*) FROM audit_events WHERE action_name='UPLOAD_SESSION_COMPLETED'",
                            Integer.class));
        } finally {
            pool.shutdownNow();
            assertTrue(pool.awaitTermination(5, TimeUnit.SECONDS));
        }
    }

    @Test
    void tenParallelChunkRequestsDoNotExhaustTheConnectionPoolThroughNestedTransactions()
            throws Exception {
        var ids = new ArrayList<String>();
        for (int i = 0; i < 10; i++)
            ids.add(
                    create(WorkflowIntegrationTest.OBJ, "upload-pool-stress-00" + i)
                            .get("id")
                            .toString());
        var pool = Executors.newFixedThreadPool(10);
        var ready = new java.util.concurrent.CyclicBarrier(10);
        try {
            var attempts = new ArrayList<java.util.concurrent.Future<Map<String, Object>>>();
            for (String id : ids)
                attempts.add(
                        pool.submit(
                                () -> {
                                    ready.await(10, TimeUnit.SECONDS);
                                    return chunk(id, 0, WorkflowIntegrationTest.OBJ);
                                }));
            for (var result : attempts)
                assertEquals(
                        (long) WorkflowIntegrationTest.OBJ.length,
                        result.get(15, TimeUnit.SECONDS).get("uploadedBytes"));
            assertEquals(
                    10,
                    db.queryForObject("SELECT COUNT(*) FROM upload_session_chunks", Integer.class));
            assertEquals(
                    10,
                    db.queryForObject(
                            "SELECT COUNT(*) FROM upload_staging_objects", Integer.class));
            for (String id : ids) uploads.cancel(id, "alice");
            uploads.cleanupExpired();
            assertEquals(
                    0,
                    db.queryForObject(
                            "SELECT COUNT(*) FROM upload_staging_objects", Integer.class));
        } finally {
            pool.shutdownNow();
            assertTrue(pool.awaitTermination(5, TimeUnit.SECONDS));
        }
    }

    @Test
    void cancellationRacingCompletionCannotCreateAnAssetInACancelledSession() throws Exception {
        byte[] bytes = WorkflowIntegrationTest.OBJ;
        String id = create(bytes, "upload-cancel-race001").get("id").toString();
        chunk(id, 0, bytes);
        var pool = Executors.newFixedThreadPool(2);
        var ready = new java.util.concurrent.CyclicBarrier(2);
        try {
            var completion =
                    pool.submit(
                            () -> {
                                ready.await(10, TimeUnit.SECONDS);
                                try {
                                    uploads.complete(id, "alice");
                                    return 200;
                                } catch (ResponseStatusException error) {
                                    return error.getStatusCode().value();
                                }
                            });
            var cancellation =
                    pool.submit(
                            () -> {
                                ready.await(10, TimeUnit.SECONDS);
                                try {
                                    uploads.cancel(id, "alice");
                                    return 204;
                                } catch (ResponseStatusException error) {
                                    return error.getStatusCode().value();
                                }
                            });
            int completed = completion.get(15, TimeUnit.SECONDS),
                    cancelled = cancellation.get(15, TimeUnit.SECONDS);
            assertTrue(
                    (completed == 200 && cancelled == 409)
                            || (completed == 409 && cancelled == 204));
            String status = uploads.get(id, "alice").get("status").toString();
            assertEquals(completed == 200 ? "COMPLETED" : "CANCELLED", status);
            assertEquals(
                    completed == 200 ? 1 : 0,
                    db.queryForObject("SELECT COUNT(*) FROM assets", Integer.class));
        } finally {
            pool.shutdownNow();
            assertTrue(pool.awaitTermination(5, TimeUnit.SECONDS));
        }
    }

    @Test
    void openQuotaIsBoundedAndProjectDeletionCannotOrphanAnActiveUpload() throws Exception {
        for (int i = 0; i < 10; i++)
            create(WorkflowIntegrationTest.OBJ, "upload-quota-test-000" + i);
        assertStatus(409, () -> create(WorkflowIntegrationTest.OBJ, "upload-quota-excess01"));
        mvc.perform(delete("/api/v1/projects/p").with(user("alice")).with(csrf()))
                .andExpect(status().isConflict());
        var ids = db.queryForList("SELECT id FROM upload_sessions", String.class);
        for (String id : ids) uploads.cancel(id, "alice");
        create(WorkflowIntegrationTest.OBJ, "upload-quota-after001");
        mvc.perform(
                        get("/api/v1/audit")
                                .with(user("viewer"))
                                .param("projectId", "p")
                                .param("q", "UPLOAD_SESSION_CREATED"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(11));
        mvc.perform(
                        get("/api/v1/audit")
                                .with(user("bob"))
                                .param("projectId", "other")
                                .param("q", "UPLOAD_SESSION_CREATED"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(0));
    }

    @Test
    void multipartChunkEndpointAndPlyAdmissionPreserveStrictPermissions() throws Exception {
        byte[] bytes = WorkflowIntegrationTest.OBJ;
        String id = create(bytes, "upload-http-test-0001").get("id").toString();
        mvc.perform(
                        multipart(base + "/" + id + "/chunks/0")
                                .file(
                                        new MockMultipartFile(
                                                "file", "chunk", "application/octet-stream", bytes))
                                .param("sha256", hash(bytes))
                                .with(user("alice"))
                                .with(csrf())
                                .with(
                                        request -> {
                                            request.setMethod("PUT");
                                            return request;
                                        }))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.uploadedChunks[0].index").value(0));
        String mesh =
                "ply\nformat ascii 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n0 0 0\n1 0 0\n0 1 0\n3 0 1 2\n";
        mvc.perform(
                        multipart("/api/v1/assets")
                                .file(
                                        new MockMultipartFile(
                                                "file",
                                                "mesh.ply",
                                                "application/octet-stream",
                                                mesh.getBytes(StandardCharsets.US_ASCII)))
                                .param("projectId", "p")
                                .param("name", "PLY网格")
                                .param("units", "mm")
                                .param("upAxis", "Y")
                                .with(user("alice"))
                                .with(csrf()))
                .andExpect(status().isCreated());
        String cloud = mesh.replace("element face 1\nproperty list uchar int vertex_indices\n", "");
        mvc.perform(
                        multipart("/api/v1/assets")
                                .file(
                                        new MockMultipartFile(
                                                "file",
                                                "cloud.ply",
                                                "application/octet-stream",
                                                cloud.getBytes(StandardCharsets.US_ASCII)))
                                .param("projectId", "p")
                                .param("name", "纯点云拒绝")
                                .param("units", "mm")
                                .param("upAxis", "Y")
                                .with(user("alice"))
                                .with(csrf()))
                .andExpect(status().isBadRequest());
    }
}
