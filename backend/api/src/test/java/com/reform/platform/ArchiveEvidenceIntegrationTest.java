package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.reform.platform.common.Values;
import com.reform.platform.infrastructure.storage.ObjectStorageService;
import com.reform.platform.modules.archive.service.ArchiveExportService;
import com.reform.platform.modules.blockchain.service.ArchiveEvidenceService;
import com.reform.platform.modules.blockchain.service.EvidencePayload;
import com.reform.platform.modules.blockchain.service.EvidenceSettings;
import com.reform.platform.modules.blockchain.service.WeBaseClient;
import com.reform.platform.modules.project.service.DownloadPolicyService;
import com.reform.platform.modules.repair.service.WorkflowService;
import com.reform.platform.modules.task.service.TaskService;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.zip.ZipInputStream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

/** Real H2 transactions and in-memory object bytes; the external chain is deliberately mocked. */
@SpringBootTest(
        classes = {AifixApplication.class, WorkflowIntegrationTest.Storage.class},
        properties = {
            "spring.datasource.url=jdbc:h2:mem:evidence;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
            "app.blockchain.enabled=true",
            "app.blockchain.front-url=http://127.0.0.1:1",
            "app.blockchain.contract-address=0x1111111111111111111111111111111111111111",
            "app.blockchain.signer-address=0x2222222222222222222222222222222222222222",
            "app.blockchain.initial-delay-ms=3600000"
        })
@AutoConfigureMockMvc
@ActiveProfiles("test")
class ArchiveEvidenceIntegrationTest {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;
    @Autowired WorkflowService workflow;
    @Autowired TaskService tasks;
    @Autowired ArchiveEvidenceService evidence;
    @Autowired com.reform.platform.modules.blockchain.mapper.ArchiveEvidenceMapper evidenceMapper;
    @Autowired com.reform.platform.modules.auth.service.Access access;
    @Autowired ArchiveExportService exports;
    @Autowired DownloadPolicyService policies;
    @Autowired ObjectStorageService storage;
    @Autowired PlatformTransactionManager transactions;
    @MockitoBean WeBaseClient chain;
    WorkflowIntegrationTest fixture;
    static final String TX = "0x" + "a".repeat(64);
    static final long RECORDED = System.currentTimeMillis();

    @BeforeEach
    void setup() {
        fixture = new WorkflowIntegrationTest();
        fixture.mvc = mvc;
        fixture.db = db;
        fixture.flow = workflow;
        fixture.tasks = tasks;
        fixture.setup();
        when(chain.read(anyMap())).thenReturn(missing());
        when(chain.matches(anyMap(), any())).thenCallRealMethod();
        when(chain.eventMatches(anyMap(), anyMap())).thenReturn(true);
    }

    record Candidate(String asset, String version) {}

    Candidate candidate() {
        var asset = fixture.finishAnalysis(fixture.upload());
        var plan = fixture.createDraft(asset);
        var result = fixture.finishRepair(plan, fixture.quality());
        return new Candidate(asset.get("id").toString(), result.get("outputVersionId").toString());
    }

    String adopt(Candidate candidate) {
        return workflow.decide(
                        candidate.asset(),
                        candidate.version(),
                        "ADOPT",
                        "Synthetic fixture; chain mocked",
                        "alice")
                .get("archiveId")
                .toString();
    }

    String archive() {
        return adopt(candidate());
    }

    Map<String, Object> row(String id) {
        return db.queryForMap("SELECT * FROM archive_blockchain_evidence WHERE archive_id=?", id);
    }

    WeBaseClient.ChainRecord found(Map<String, Object> row) {
        return new WeBaseClient.ChainRecord(
                true,
                row.get("asset_key").toString(),
                row.get("source_hash").toString(),
                row.get("result_hash").toString(),
                row.get("evidence_hash").toString(),
                row.get("signer_address").toString(),
                RECORDED,
                2);
    }

    WeBaseClient.ChainRecord missing() {
        return new WeBaseClient.ChainRecord(
                false,
                "0".repeat(64),
                "0".repeat(64),
                "0".repeat(64),
                "0".repeat(64),
                "0x" + "0".repeat(40),
                0,
                0);
    }

    Map<String, Object> receipt(Map<String, Object> row) {
        return Map.of(
                "transactionHash",
                TX,
                "blockNumber",
                "0x2",
                "status",
                "0x0",
                "to",
                row.get("contract_address"),
                "logs",
                java.util.List.of());
    }

    void successfulChain(String id) {
        var row = row(id);
        when(chain.read(anyMap())).thenReturn(missing(), found(row));
        when(chain.submit(anyMap())).thenReturn(receipt(row));
        when(chain.receipt(anyMap(), eq(TX))).thenReturn(receipt(row));
    }

    void failState(String id) {
        db.update(
                "UPDATE archive_blockchain_evidence SET status='FAILED',attempts=5 WHERE archive_id=?",
                id);
    }

    int count(String table) {
        return db.queryForObject("SELECT COUNT(*) FROM " + table, Integer.class);
    }

    void policy(String role, String category, boolean allowed) {
        var current = policies.get("p", "alice");
        var rules = new LinkedHashMap<String, Object>(Values.object(current.get("rules")));
        var roleRules = new LinkedHashMap<String, Object>(Values.object(rules.get(role)));
        roleRules.put(category, allowed);
        rules.put(role, roleRules);
        policies.update("p", Map.of("revision", current.get("revision"), "rules", rules), "alice");
    }

    @Test
    void evidenceCenterRestrictsCountsSearchAndPreviewToCurrentFilePolicy() throws Exception {
        String id = archive();
        successfulChain(id);
        assertTrue(evidence.processNext());
        when(chain.blockHeight(anyMap())).thenReturn(73L);
        var raw = new java.util.HashMap<>(receipt(row(id)));
        raw.put("input", "private calldata");
        raw.put("internalKey", "hidden");
        when(chain.receipt(anyMap(), eq(TX))).thenReturn(raw);
        String prefix = "/api/v1/evidence-center";
        mvc.perform(get(prefix + "/overview").with(user("viewer")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.stats.confirmed").value(1))
                .andExpect(jsonPath("$.data.chain.height").value(73))
                .andExpect(jsonPath("$.data.recent[0].transactionHash").value(TX));
        mvc.perform(get(prefix + "/transactions/" + TX).with(user("viewer")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.record.archiveId").value(id))
                .andExpect(jsonPath("$.data.receipt.transactionHash").value(TX))
                .andExpect(jsonPath("$.data.receipt.input").doesNotExist())
                .andExpect(jsonPath("$.data.receipt.internalKey").doesNotExist());
        mvc.perform(get(prefix + "/transactions/nope").with(user("viewer")))
                .andExpect(status().isBadRequest());
        policy("VIEWER", "CANDIDATE", false);
        mvc.perform(get(prefix + "/transactions/" + TX).with(user("viewer")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.record.previewFileId").doesNotExist())
                .andExpect(jsonPath("$.data.record.coverUrl").doesNotExist());
        policy("VIEWER", "ARCHIVE", false);
        mvc.perform(get(prefix + "/overview").with(user("viewer")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.stats.total").value(0));
        mvc.perform(get(prefix + "/transactions/" + TX).with(user("viewer")))
                .andExpect(status().isNotFound());
    }

    @Test
    void evidenceCenterKeepsArchiveVisibleWhenChainOffline() throws Exception {
        var id = archive();
        successfulChain(id);
        assertTrue(evidence.processNext());
        when(chain.blockHeight(anyMap())).thenThrow(new WeBaseClient.ChainError("OFFLINE", false));
        when(chain.receipt(anyMap(), eq(TX)))
                .thenThrow(new WeBaseClient.ChainError("OFFLINE", false));
        mvc.perform(get("/api/v1/evidence-center/overview").with(user("viewer")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.chain.status").value("UNAVAILABLE"))
                .andExpect(jsonPath("$.data.chain.height").doesNotExist());
        mvc.perform(get("/api/v1/evidence-center/transactions/" + TX).with(user("viewer")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.receiptStatus").value("UNAVAILABLE"))
                .andExpect(jsonPath("$.data.record.archiveId").value(id));
    }

    @Test
    void onlyAdoptionCreatesOneEvidenceAndMaterialIsFrozen() {
        var rejected = candidate();
        workflow.decide(
                rejected.asset(), rejected.version(), "REJECT", "Rejected fixture", "reviewer");
        assertEquals(0, count("archive_blockchain_evidence"));
        assertEquals(0, count("archives"));
        String id = archive();
        var row = row(id);
        assertEquals("PENDING", row.get("status"));
        assertEquals(0, ((Number) row.get("attempts")).intValue());
        assertEquals(EvidencePayload.archiveKey(id), row.get("archive_key"));
        byte[] bytes = evidence.payload(id, "viewer");
        assertEquals(row.get("evidence_hash"), EvidencePayload.hash(bytes));
        var payload = Values.object(new String(bytes, StandardCharsets.UTF_8));
        assertEquals(workflow.archive(id, "alice").get("manifest"), payload.get("manifest"));
        assertEquals(1, count("archive_blockchain_evidence"));
        verifyNoInteractions(chain);
    }

    @Test
    void rollbackCannotLeaveArchiveWithoutItsEvidenceOrEvidenceWithoutArchive() {
        var candidate = candidate();
        assertThrows(
                IllegalStateException.class,
                () ->
                        new TransactionTemplate(transactions)
                                .execute(
                                        status -> {
                                            adopt(candidate);
                                            throw new IllegalStateException(
                                                    "Force outer transaction rollback");
                                        }));
        assertEquals(0, count("archives"));
        assertEquals(0, count("archive_blockchain_evidence"));
        assertEquals(
                "READY",
                db.queryForObject(
                        "SELECT status FROM asset_versions WHERE id=?",
                        String.class,
                        candidate.version()));
        assertFalse(
                db.queryForObject(
                                "SELECT status FROM assets WHERE id=?",
                                String.class,
                                candidate.asset())
                        .equals("ARCHIVED"));
    }

    @Test
    void historyIsExplicitlyNotRequestedAndCannotBeBackfilledByRetry() throws Exception {
        String id = archive();
        db.update("DELETE FROM archive_blockchain_evidence WHERE archive_id=?", id);
        assertEquals("NOT_REQUESTED", evidence.info(id, "viewer").get("status"));
        assertFalse((Boolean) evidence.info(id, "alice").get("canRetry"));
        mvc.perform(
                        post("/api/v1/archives/" + id + "/evidence/retry")
                                .contentType("application/json")
                                .content("{}")
                                .with(user("alice"))
                                .with(csrf()))
                .andExpect(status().isConflict());
        mvc.perform(get("/api/v1/archives/" + id + "/evidence/payload").with(user("alice")))
                .andExpect(status().isNotFound());
        assertEquals(0, count("archive_blockchain_evidence"));
        verifyNoInteractions(chain);
    }

    @Test
    void disabledFeaturePausesExistingQueueAndDoesNotCreateImplicitHistoryWork() {
        String id = archive();
        var disabled =
                new ArchiveEvidenceService(
                        evidenceMapper,
                        access,
                        policies,
                        storage,
                        new EvidenceSettings(false, "", 1, 1, "", ""),
                        chain,
                        transactions);
        assertFalse(disabled.processNext());
        disabled.onArchived("historical", "p", "asset", "version", "decision", "alice", Map.of());
        assertEquals(1, count("archive_blockchain_evidence"));
        assertEquals("PENDING", row(id).get("status"));
        failState(id);
        assertThrows(ResponseStatusException.class, () -> disabled.retry(id, "alice"));
        verifyNoInteractions(chain);
    }

    @Test
    void payloadAndVerificationObserveCurrentCategoryAndProjectPermissions() throws Exception {
        String id = archive();
        var row = row(id);
        when(chain.read(anyMap())).thenReturn(found(row));
        mvc.perform(get("/api/v1/archives/" + id + "/evidence").with(user("bob")))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/archives/" + id + "/evidence/payload").with(user("viewer")))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"));
        policy("VIEWER", "SOURCE", false);
        mvc.perform(get("/api/v1/archives/" + id + "/evidence").with(user("viewer")))
                .andExpect(status().isOk());
        mvc.perform(get("/api/v1/archives/" + id + "/evidence/payload").with(user("viewer")))
                .andExpect(status().isForbidden());
        assertEquals("FORBIDDEN", evidence.verify(id, "viewer").get("filesStatus"));
        policy("VIEWER", "ARCHIVE", false);
        mvc.perform(get("/api/v1/archives/" + id + "/evidence").with(user("viewer")))
                .andExpect(status().isForbidden());
        mvc.perform(
                        post("/api/v1/archives/" + id + "/evidence/verify")
                                .contentType("application/json")
                                .content("{}")
                                .with(user("viewer"))
                                .with(csrf()))
                .andExpect(status().isForbidden());
    }

    @Test
    void retryIsReviewerScopedAndAllowedOnSealedProjectWithoutChangingPayload() throws Exception {
        String id = archive();
        String payload = row(id).get("payload_json").toString();
        failState(id);
        db.update("UPDATE projects SET status='ARCHIVED' WHERE id='p'");
        for (String user : java.util.List.of("viewer", "editor")) {
            mvc.perform(
                            post("/api/v1/archives/" + id + "/evidence/retry")
                                    .contentType("application/json")
                                    .content("{}")
                                    .with(user(user))
                                    .with(csrf()))
                    .andExpect(status().isForbidden());
        }
        for (String user : java.util.List.of("alice", "reviewer", "admin")) {
            failState(id);
            assertEquals("PENDING", evidence.retry(id, user).get("status"));
            assertEquals(payload, row(id).get("payload_json"));
            assertEquals(0, ((Number) row(id).get("attempts")).intValue());
        }
        assertThrows(ResponseStatusException.class, () -> evidence.retry(id, "reviewer"));
        assertEquals(1, count("archive_blockchain_evidence"));
    }

    @Test
    void controllerRejectsInjectedChainParametersAndMissingCsrf() throws Exception {
        String id = archive();
        failState(id);
        mvc.perform(
                        post("/api/v1/archives/" + id + "/evidence/retry")
                                .contentType("application/json")
                                .content("{}")
                                .with(user("alice")))
                .andExpect(status().isForbidden());
        mvc.perform(
                        post("/api/v1/archives/" + id + "/evidence/retry")
                                .contentType("application/json")
                                .content("{\"contractAddress\":\"other\"}")
                                .with(user("alice"))
                                .with(csrf()))
                .andExpect(status().isBadRequest());
        mvc.perform(
                        post("/api/v1/archives/" + id + "/evidence/verify")
                                .contentType("application/json")
                                .content("{\"evidenceHash\":\"fake\"}")
                                .with(user("alice"))
                                .with(csrf()))
                .andExpect(status().isBadRequest());
        verifyNoInteractions(chain);
    }

    @Test
    void processingChecksRealFrozenFilesThenConfirmsAndExportsSamePayload() throws Exception {
        String id = archive();
        byte[] before = evidence.payload(id, "alice");
        successfulChain(id);
        assertTrue(evidence.processNext());
        assertFalse(evidence.processNext());
        var info = evidence.info(id, "viewer");
        assertEquals("CONFIRMED", info.get("status"));
        assertEquals(TX, info.get("transactionHash"));
        assertEquals(2L, ((Number) info.get("blockNumber")).longValue());
        assertEquals(
                Instant.ofEpochMilli(RECORDED), ((Timestamp) info.get("recordedAt")).toInstant());
        assertArrayEquals(before, evidence.payload(id, "alice"));
        var check = evidence.verify(id, "viewer");
        assertEquals("MATCH", check.get("chainStatus"));
        assertEquals("MATCH", check.get("filesStatus"));
        assertEquals(8, check.get("checkedFiles"));
        try (var bundle = exports.build(id, "viewer");
                var zip =
                        new ZipInputStream(
                                new ByteArrayInputStream(Files.readAllBytes(bundle.path())))) {
            var files = new LinkedHashMap<String, byte[]>();
            for (var entry = zip.getNextEntry(); entry != null; entry = zip.getNextEntry())
                files.put(entry.getName(), zip.readAllBytes());
            assertArrayEquals(before, files.get("evidence.json"));
            var proof =
                    Values.object(
                            new String(
                                    files.get("blockchain-receipt.json"), StandardCharsets.UTF_8));
            assertEquals(TX, proof.get("transactionHash"));
            assertEquals(row(id).get("evidence_hash"), proof.get("evidenceHash"));
        }
        verify(chain, times(1)).submit(anyMap());
    }

    @Test
    void exportInfoCountsFrozenEvidenceAndConfirmedReceiptInSupportingTotals() throws Exception {
        String id = archive();
        var payload = evidence.payload(id, "alice");
        var before = exports.info(id, "viewer");
        long modelBytes =
                EvidencePayload.files(Values.object(workflow.archive(id, "alice").get("manifest")))
                        .stream()
                        .mapToLong(EvidencePayload.File::size)
                        .sum();
        assertEquals(modelBytes + payload.length, ((Number) before.get("totalBytes")).longValue());
        assertEquals(9, ((Number) before.get("fileCount")).intValue());
        successfulChain(id);
        assertTrue(evidence.processNext());
        var extras = evidence.exportExtras(id, "viewer");
        var after = exports.info(id, "viewer");
        assertEquals(10, ((Number) after.get("fileCount")).intValue());
        assertEquals(
                modelBytes + extras.values().stream().mapToLong(bytes -> bytes.length).sum(),
                ((Number) after.get("totalBytes")).longValue());
    }

    @Test
    void unavailableChainKeepsLocalArchiveAndBacksOffWithoutBlindResubmission() {
        String id = archive();
        doThrow(new WeBaseClient.ChainError("WEBASE_UNAVAILABLE", false))
                .when(chain)
                .validateTarget(anyMap());
        assertTrue(evidence.processNext());
        var row = row(id);
        assertEquals("PENDING", row.get("status"));
        assertEquals(1, ((Number) row.get("attempts")).intValue());
        assertTrue(((Timestamp) row.get("next_attempt_at")).toInstant().isAfter(Instant.now()));
        assertEquals(id, workflow.archive(id, "alice").get("id"));
        assertFalse(evidence.processNext());
        verify(chain, never()).submit(anyMap());
    }

    @Test
    void submissionTimeoutReconcilesExistingContractRecordInsteadOfWritingAgain() {
        String id = archive();
        var row = row(id);
        when(chain.read(anyMap())).thenReturn(missing());
        when(chain.submit(anyMap()))
                .thenThrow(new WeBaseClient.ChainError("WEBASE_UNAVAILABLE", false));
        assertTrue(evidence.processNext());
        assertEquals("PENDING", row(id).get("status"));
        db.update(
                "UPDATE archive_blockchain_evidence SET next_attempt_at=? WHERE archive_id=?",
                Timestamp.from(Instant.now().minusSeconds(1)),
                id);
        when(chain.read(anyMap())).thenReturn(found(row));
        when(chain.recoverReceipt(anyMap(), eq(2L), any(Runnable.class))).thenReturn(receipt(row));
        assertTrue(evidence.processNext());
        assertEquals("CONFIRMED", row(id).get("status"));
        verify(chain, times(1)).submit(anyMap());
        verify(chain, times(1)).recoverReceipt(anyMap(), eq(2L), any(Runnable.class));
    }

    @Test
    void noEventDuplicateSubmissionRecoversOriginalReceiptRatherThanMislabelingConflict() {
        String id = archive();
        var row = row(id);
        String duplicateTx = "0x" + "b".repeat(64);
        var duplicateReceipt =
                Map.<String, Object>of(
                        "transactionHash",
                        duplicateTx,
                        "blockNumber",
                        "0x3",
                        "status",
                        "0x0",
                        "to",
                        row.get("contract_address"),
                        "logs",
                        java.util.List.of());
        when(chain.read(anyMap())).thenReturn(missing(), found(row));
        when(chain.submit(anyMap())).thenReturn(duplicateReceipt);
        when(chain.receipt(anyMap(), eq(duplicateTx))).thenReturn(duplicateReceipt);
        when(chain.eventMatches(anyMap(), eq(duplicateReceipt))).thenReturn(false);
        when(chain.recoverReceipt(anyMap(), eq(2L), any(Runnable.class))).thenReturn(receipt(row));
        assertTrue(evidence.processNext());
        assertEquals("CONFIRMED", row(id).get("status"));
        assertEquals(TX, row(id).get("transaction_hash"));
        assertEquals(2L, ((Number) row(id).get("block_number")).longValue());
        verify(chain, times(1)).submit(anyMap());
        verify(chain, times(1)).recoverReceipt(anyMap(), eq(2L), any(Runnable.class));
    }

    @Test
    void losingLeaseAfterReadPreventsAnyExternalSubmissionAndCanBeRecovered() {
        String id = archive();
        var row = row(id);
        when(chain.read(anyMap()))
                .thenAnswer(
                        invocation -> {
                            db.update(
                                    "UPDATE archive_blockchain_evidence SET lease_until=? WHERE archive_id=?",
                                    Timestamp.from(Instant.now().minusSeconds(1)),
                                    id);
                            return missing();
                        });
        assertTrue(evidence.processNext());
        verify(chain, never()).submit(anyMap());
        assertNotEquals("CONFIRMED", row(id).get("status"));
        when(chain.read(anyMap())).thenReturn(found(row));
        when(chain.recoverReceipt(anyMap(), eq(2L), any(Runnable.class))).thenReturn(receipt(row));
        assertTrue(evidence.processNext());
        assertEquals("CONFIRMED", row(id).get("status"));
        verify(chain, never()).submit(anyMap());
    }

    @Test
    void conflictingRecordAndPayloadCorruptionStopWithoutAnyChainWrite() {
        String id = archive();
        var saved = found(row(id));
        var different =
                new WeBaseClient.ChainRecord(
                        true,
                        saved.assetKey(),
                        saved.sourceHash(),
                        saved.resultHash(),
                        "f".repeat(64),
                        saved.recorder(),
                        saved.recordedAt(),
                        saved.recordedBlock());
        when(chain.read(anyMap())).thenReturn(different);
        assertTrue(evidence.processNext());
        assertEquals("FAILED", row(id).get("status"));
        assertEquals("CHAIN_CONTENT_CONFLICT", row(id).get("error_code"));
        String second = archive();
        db.update(
                "UPDATE archive_blockchain_evidence SET payload_json=CONCAT(payload_json,' ') WHERE archive_id=?",
                second);
        assertTrue(evidence.processNext());
        assertEquals("EVIDENCE_INTEGRITY_FAILED", row(second).get("error_code"));
        verify(chain, never()).submit(anyMap());
    }

    @Test
    void fileCorruptionIsDifferentFromUnavailableStorageAndCannotBeAnchored() {
        String id = archive();
        String key =
                db.queryForObject(
                        "SELECT object_key FROM asset_files WHERE file_role='source' LIMIT 1",
                        String.class);
        byte[] original = storage.get(key);
        storage.put(key, "modified".getBytes(StandardCharsets.UTF_8), "application/octet-stream");
        assertTrue(evidence.processNext());
        assertEquals("FILE_INTEGRITY_FAILED", row(id).get("error_code"));
        assertEquals("MISMATCH", evidence.verify(id, "alice").get("filesStatus"));
        storage.put(key, original, "application/octet-stream");
        storage.delete(key);
        assertEquals("UNAVAILABLE", evidence.verify(id, "alice").get("filesStatus"));
        verify(chain, never()).submit(anyMap());
    }

    @Test
    void exhaustedAttemptsStopAndExpiredLeaseRecoversByQueryingKnownRecord() {
        String id = archive();
        var row = row(id);
        successfulChain(id);
        db.update(
                "UPDATE archive_blockchain_evidence SET status='PROCESSING',attempts=1,lease_token='old',lease_until=? WHERE archive_id=?",
                Timestamp.from(Instant.now().minusSeconds(1)),
                id);
        when(chain.read(anyMap())).thenReturn(found(row));
        when(chain.recoverReceipt(anyMap(), eq(2L), any(Runnable.class))).thenReturn(receipt(row));
        assertTrue(evidence.processNext());
        assertEquals("CONFIRMED", row(id).get("status"));
        String exhausted = archive();
        db.update(
                "UPDATE archive_blockchain_evidence SET status='PROCESSING',attempts=5,lease_token='old',lease_until=? WHERE archive_id=?",
                Timestamp.from(Instant.now().minusSeconds(1)),
                exhausted);
        assertFalse(evidence.processNext());
        assertEquals("FAILED", row(exhausted).get("status"));
        verify(chain, never()).submit(anyMap());
    }

    @Test
    void simultaneousPollersCannotOwnTheSameActiveLease() throws Exception {
        String id = archive();
        var row = row(id);
        var entered = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        when(chain.read(anyMap()))
                .thenAnswer(
                        invocation -> {
                            entered.countDown();
                            assertTrue(release.await(5, TimeUnit.SECONDS));
                            return found(row);
                        });
        when(chain.recoverReceipt(anyMap(), eq(2L), any(Runnable.class))).thenReturn(receipt(row));
        try (var pool = Executors.newFixedThreadPool(2)) {
            var first = pool.submit(evidence::processNext);
            assertTrue(entered.await(5, TimeUnit.SECONDS));
            assertFalse(pool.submit(evidence::processNext).get(3, TimeUnit.SECONDS));
            release.countDown();
            assertTrue(first.get(5, TimeUnit.SECONDS));
        } finally {
            release.countDown();
        }
        assertEquals("CONFIRMED", row(id).get("status"));
        assertEquals(1, ((Number) row(id).get("attempts")).intValue());
        verify(chain, times(1)).read(anyMap());
        verify(chain, never()).submit(anyMap());
    }
}
