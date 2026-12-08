package com.reform.platform.modules.blockchain.service;

import static com.reform.platform.modules.blockchain.service.EvidencePayload.archiveKey;
import static com.reform.platform.modules.blockchain.service.EvidencePayload.assetKey;
import static com.reform.platform.modules.blockchain.service.EvidencePayload.files;
import static com.reform.platform.modules.blockchain.service.EvidencePayload.freeze;
import static com.reform.platform.modules.blockchain.service.EvidencePayload.hash;
import static com.reform.platform.modules.blockchain.service.EvidencePayload.primaryHash;
import static com.reform.platform.modules.blockchain.service.EvidencePayload.text;

import com.reform.platform.common.Values;
import com.reform.platform.infrastructure.storage.ObjectStorageService;
import com.reform.platform.modules.auth.service.Access;
import com.reform.platform.modules.blockchain.entity.ArchiveEvidenceEntity;
import com.reform.platform.modules.blockchain.mapper.ArchiveEvidenceMapper;
import com.reform.platform.modules.project.service.DownloadPolicyService;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

@Service
public class ArchiveEvidenceService {
    private final ArchiveEvidenceMapper mapper;
    private final Access access;
    private final DownloadPolicyService downloads;
    private final ObjectStorageService storage;
    private final EvidenceSettings settings;
    private final WeBaseClient chain;
    private final TransactionTemplate tx;
    private final java.util.concurrent.atomic.AtomicBoolean draining =
            new java.util.concurrent.atomic.AtomicBoolean();
    private final java.util.concurrent.ExecutorService runner =
            java.util.concurrent.Executors.newSingleThreadExecutor(
                    task -> {
                        var thread = new Thread(task, "archive-evidence");
                        thread.setDaemon(true);
                        return thread;
                    });

    public ArchiveEvidenceService(
            ArchiveEvidenceMapper mapper,
            Access access,
            DownloadPolicyService downloads,
            ObjectStorageService storage,
            EvidenceSettings settings,
            WeBaseClient chain,
            PlatformTransactionManager transactions) {
        this.mapper = mapper;
        this.access = access;
        this.downloads = downloads;
        this.storage = storage;
        this.settings = settings;
        this.chain = chain;
        this.tx = new TransactionTemplate(transactions);
    }

    /** Called only inside the successful ADOPT transaction; never calls the chain. */
    public void onArchived(
            String archive,
            String project,
            String asset,
            String version,
            String decision,
            String actor,
            Map<String, Object> manifest) {
        if (!settings.enabled()) return;
        if (!org.springframework.transaction.support.TransactionSynchronizationManager
                .isActualTransactionActive())
            throw new IllegalStateException("Evidence must be created atomically with archive");
        String payload = freeze(archive, project, asset, version, decision, actor, manifest);
        var evidence = new ArchiveEvidenceEntity();
        evidence.archiveId = archive;
        evidence.projectId = project;
        evidence.assetId = asset;
        evidence.archiveKey = archiveKey(archive);
        evidence.assetKey = assetKey(asset);
        evidence.sourceHash = primaryHash(manifest, "source", "source");
        evidence.resultHash = primaryHash(manifest, "candidate", "candidate");
        evidence.evidenceHash = hash(payload);
        evidence.payloadJson = payload;
        evidence.chainId = settings.chainId();
        evidence.groupId = settings.groupId();
        evidence.frontUrl = settings.frontUrl();
        evidence.contractAddress = settings.contractAddress();
        evidence.signerAddress = settings.signerAddress();
        evidence.status = "PENDING";
        evidence.nextAttemptAt = now();
        evidence.createdAt = now();
        evidence.updatedAt = now();
        mapper.insert(evidence);
        access.audit(actor, "ARCHIVE_EVIDENCE_QUEUED", archive);
    }

    private Map<String, Object> archive(String id, String user) {
        var rows = mapper.archive(id);
        if (rows.isEmpty()) throw Values.missing();
        downloads.require(rows.getFirst().get("project_id").toString(), "ARCHIVE", user);
        return rows.getFirst();
    }

    private Map<String, Object> row(String id) {
        var rows = mapper.evidence(id, false);
        return rows.isEmpty() ? null : rows.getFirst();
    }

    private boolean reviewer(String project, String user) {
        return Set.of("OWNER", "REVIEWER").contains(access.projectRole(project, user));
    }

    public Map<String, Object> info(String id, String user) {
        var archive = archive(id, user);
        return present(archive, row(id), user);
    }

    private Map<String, Object> present(
            Map<String, Object> archive, Map<String, Object> row, String user) {
        var result = new LinkedHashMap<String, Object>();
        result.put("archiveId", archive.get("id"));
        result.put("enabled", settings.enabled());
        result.put("status", row == null ? "NOT_REQUESTED" : row.get("status"));
        result.put(
                "canRetry",
                row != null
                        && "FAILED".equals(row.get("status"))
                        && settings.enabled()
                        && reviewer(text(archive.get("project_id")), user));
        if (row != null) {
            for (String name :
                    List.of(
                            "archive_key",
                            "asset_key",
                            "source_hash",
                            "result_hash",
                            "evidence_hash",
                            "chain_id",
                            "group_id",
                            "contract_address",
                            "transaction_hash",
                            "block_number",
                            "recorded_at",
                            "attempts",
                            "next_attempt_at",
                            "error_code",
                            "error_message",
                            "verified_at"))
                result.putAll(
                        Values.camel(java.util.Collections.singletonMap(name, row.get(name))));
            result.put("recorder", row.get("signer_address"));
        }
        return result;
    }

    public byte[] payload(String id, String user) {
        archive(id, user);
        var row = row(id);
        if (row == null) throw Values.missing();
        authorizeFiles(row, user);
        validateLocal(row);
        byte[] bytes = text(row.get("payload_json")).getBytes(StandardCharsets.UTF_8);
        archive(id, user);
        authorizeFiles(row, user);
        return bytes;
    }

    public Map<String, Object> retry(String id, String user) {
        return tx.execute(
                status -> {
                    var archive = archive(id, user);
                    if (!reviewer(text(archive.get("project_id")), user)) throw Values.forbidden();
                    if (!settings.enabled()) throw Values.conflict("区块链存证当前未启用");
                    var rows = mapper.evidence(id, true);
                    if (rows.isEmpty()) throw Values.conflict("此归档未申请存证，不支持历史补录");
                    if (!"FAILED".equals(rows.getFirst().get("status")))
                        throw Values.conflict("仅可重试已有失败存证任务");
                    mapper.resetFailed(now(), id);
                    access.audit(user, "ARCHIVE_EVIDENCE_RETRIED", id);
                    return present(archive, row(id), user);
                });
    }

    public Map<String, Object> verify(String id, String user) {
        archive(id, user);
        var row = row(id);
        if (row == null)
            return Map.of(
                    "chainStatus",
                    "NOT_FOUND",
                    "filesStatus",
                    "UNAVAILABLE",
                    "checkedAt",
                    Instant.now().toString(),
                    "message",
                    "此归档未申请存证");
        String chainStatus = "UNAVAILABLE", filesStatus = "UNAVAILABLE";
        int checked = 0;
        try {
            validateLocal(row);
            chain.validateTarget(row);
            var found = chain.read(row);
            chainStatus =
                    !found.exists()
                            ? "NOT_FOUND"
                            : chain.matches(row, found) ? "MATCH" : "MISMATCH";
        } catch (WeBaseClient.ChainError error) {
            if (error.code.equals("EVIDENCE_INTEGRITY_FAILED")) chainStatus = "MISMATCH";
        }
        try {
            authorizeFiles(row, user);
            checked = verifyFiles(row);
            filesStatus = "MATCH";
            authorizeFiles(row, user);
        } catch (ResponseStatusException error) {
            if (error.getStatusCode().value() == 403) filesStatus = "FORBIDDEN";
            else throw error;
        } catch (WeBaseClient.ChainError error) {
            filesStatus =
                    error.code.equals("FILE_INTEGRITY_FAILED")
                                    || error.code.equals("EVIDENCE_INTEGRITY_FAILED")
                            ? "MISMATCH"
                            : "UNAVAILABLE";
        }
        archive(id, user);
        if ("MATCH".equals(chainStatus) && "MATCH".equals(filesStatus))
            mapper.markVerified(now(), id);
        access.audit(user, "ARCHIVE_EVIDENCE_VERIFIED", id);
        return Map.of(
                "chainStatus",
                chainStatus,
                "filesStatus",
                filesStatus,
                "checkedFiles",
                checked,
                "checkedAt",
                Instant.now().toString(),
                "message",
                "MATCH".equals(chainStatus) && "MATCH".equals(filesStatus)
                        ? "链上摘要与归档文件一致"
                        : "核验结果以链上记录与文件检查分别为准；不可用不表示内容遭到篡改");
    }

    public Map<String, byte[]> exportExtras(String id, String user) {
        archive(id, user);
        var row = row(id);
        if (row == null) return Map.of();
        var result = new LinkedHashMap<String, byte[]>();
        result.put("evidence.json", payload(id, user));
        if ("CONFIRMED".equals(row.get("status"))) {
            var proof = present(archive(id, user), row, user);
            proof.remove("canRetry");
            proof.remove("enabled");
            proof.put("receipt", Values.object(row.get("receipt_json")));
            result.put(
                    "blockchain-receipt.json",
                    Values.encode(proof).getBytes(StandardCharsets.UTF_8));
        }
        return result;
    }

    private Map<String, Object> manifest(Map<String, Object> row) {
        return Values.object(Values.object(row.get("payload_json")).get("manifest"));
    }

    private void validateLocal(Map<String, Object> row) {
        try {
            if (!hash(text(row.get("payload_json"))).equals(row.get("evidence_hash")))
                throw new IllegalArgumentException();
            var payload = Values.object(row.get("payload_json"));
            var saved = manifest(row);
            var archives = mapper.archive(row.get("archive_id").toString());
            if (archives.isEmpty()
                    || !text(payload.get("archiveId")).equals(text(row.get("archive_id")))
                    || !text(payload.get("assetId")).equals(text(row.get("asset_id")))
                    || !text(payload.get("projectId")).equals(text(row.get("project_id")))
                    || !text(archives.getFirst().get("asset_id")).equals(text(row.get("asset_id")))
                    || !text(archives.getFirst().get("project_id"))
                            .equals(text(row.get("project_id")))
                    || !text(payload.get("candidateVersionId"))
                            .equals(text(archives.getFirst().get("version_id")))
                    || !text(payload.get("decisionId"))
                            .equals(text(archives.getFirst().get("decision_id")))
                    || !text(payload.get("archivedBy"))
                            .equals(text(archives.getFirst().get("created_by")))
                    || !text(payload.get("archivedAt")).equals(text(saved.get("archivedAt")))
                    || !Values.object(archives.getFirst().get("manifest_json")).equals(saved)
                    || !archiveKey(text(row.get("archive_id"))).equals(row.get("archive_key"))
                    || !assetKey(text(row.get("asset_id"))).equals(row.get("asset_key"))
                    || !primaryHash(saved, "source", "source").equals(row.get("source_hash"))
                    || !primaryHash(saved, "candidate", "candidate").equals(row.get("result_hash")))
                throw new IllegalArgumentException();
            files(saved);
        } catch (org.springframework.dao.DataAccessException error) {
            throw new WeBaseClient.ChainError("EVIDENCE_STORAGE_UNAVAILABLE", false);
        } catch (RuntimeException error) {
            throw new WeBaseClient.ChainError("EVIDENCE_INTEGRITY_FAILED", true);
        }
    }

    private void authorizeFiles(Map<String, Object> row, String user) {
        var categories = new java.util.HashSet<String>();
        categories.add("ARCHIVE");
        var manifest = manifest(row);
        for (var file : files(manifest)) {
            var category =
                    file.reference()
                            ? downloads.referenceCategory(
                                    file.assetId(), file.versionId(), file.id())
                            : downloads.fileCategory(file.id(), file.assetId(), file.versionId());
            if (!category.projectId().equals(text(row.get("project_id")))) throw Values.missing();
            categories.add(category.category());
        }
        if (Values.object(manifest.get("contextSnapshot")).get("references")
                instanceof List<?> references)
            for (Object raw : references) {
                var reference = Values.object(raw);
                if ("NOTE".equals(reference.get("kind"))
                        && reference.get("id") instanceof String id
                        && mapper.countVisionApplications(id) > 0) categories.add("REFERENCE");
            }
        downloads.requireCategories(text(row.get("project_id")), categories, user);
    }

    private int verifyFiles(Map<String, Object> row) {
        return verifyFiles(row, () -> {});
    }

    private int verifyFiles(Map<String, Object> row, Runnable heartbeat) {
        validateLocal(row);
        int checked = 0;
        for (var file : files(manifest(row))) {
            heartbeat.run();
            var rows =
                    file.reference()
                            ? mapper.referenceFile(file.id(), file.assetId(), file.versionId())
                            : mapper.modelFile(
                                    file.id(), file.assetId(), file.versionId(), file.role());
            if (rows.size() != 1
                    || !file.sha256().equals(rows.getFirst().get("sha256"))
                    || ((Number) rows.getFirst().get("byte_size")).longValue() != file.size())
                throw new WeBaseClient.ChainError("FILE_INTEGRITY_FAILED", true);
            com.reform.platform.common.StreamDigest actual;
            try (var input = storage.open(text(rows.getFirst().get("object_key")))) {
                actual =
                        com.reform.platform.common.StreamDigest.copy(
                                input, java.io.OutputStream.nullOutputStream(), file.size());
            } catch (com.reform.platform.common.StreamDigest.ExcessLength e) {
                throw new WeBaseClient.ChainError("FILE_INTEGRITY_FAILED", true);
            } catch (RuntimeException | java.io.IOException error) {
                throw new WeBaseClient.ChainError("FILE_UNAVAILABLE", false);
            }
            if (actual.size() != file.size() || !actual.sha256().equals(file.sha256()))
                throw new WeBaseClient.ChainError("FILE_INTEGRITY_FAILED", true);
            checked++;
        }
        heartbeat.run();
        return checked;
    }

    @Scheduled(
            fixedDelayString = "${app.blockchain.poll-ms:10000}",
            initialDelayString = "${app.blockchain.initial-delay-ms:15000}")
    public void drain() {
        if (!settings.enabled() || !draining.compareAndSet(false, true)) return;
        try {
            // Keep remote chain IO off Spring's shared scheduling thread so task
            // expiry, upload cleanup and other maintenance continue during an outage.
            runner.execute(
                    () -> {
                        try {
                            for (int i = 0; i < 5; i++) if (!processNext()) break;
                        } catch (RuntimeException error) {
                            org.slf4j.LoggerFactory.getLogger(getClass())
                                    .warn(
                                            "Evidence queue tick deferred: {}",
                                            error.getClass().getSimpleName());
                        } finally {
                            draining.set(false);
                        }
                    });
        } catch (java.util.concurrent.RejectedExecutionException error) {
            draining.set(false);
        }
    }

    @jakarta.annotation.PreDestroy
    public void close() {
        runner.shutdownNow();
    }

    public boolean processNext() {
        if (!settings.enabled()) return false;
        var claimed =
                tx.execute(
                        status -> {
                            mapper.recoverExpired(now());
                            var rows = mapper.lockNext(now());
                            if (rows.isEmpty()) return null;
                            var row = rows.getFirst();
                            String lease = UUID.randomUUID().toString();
                            mapper.claim(
                                    lease,
                                    Timestamp.from(Instant.now().plusSeconds(120)),
                                    now(),
                                    row.get("archive_id").toString());
                            row.put("lease_token", lease);
                            row.put("attempts", ((Number) row.get("attempts")).intValue() + 1);
                            return row;
                        });
        if (claimed == null) return false;
        try {
            verifyFiles(claimed, () -> touch(claimed));
            touch(claimed);
            chain.validateTarget(claimed);
            touch(claimed);
            var found = chain.read(claimed);
            touch(claimed);
            Map<String, Object> receipt;
            if (found.exists()) {
                if (!chain.matches(claimed, found))
                    throw new WeBaseClient.ChainError("CHAIN_CONTENT_CONFLICT", true);
                receipt =
                        chain.recoverReceipt(claimed, found.recordedBlock(), () -> touch(claimed));
            } else {
                touch(claimed);
                receipt = chain.submit(claimed);
                mapper.saveTransaction(
                        receipt.get("transactionHash").toString(),
                        now(),
                        claimed.get("archive_id").toString(),
                        claimed.get("lease_token").toString());
                touch(claimed);
                receipt = chain.receipt(claimed, text(receipt.get("transactionHash")));
                touch(claimed);
                found = chain.read(claimed);
                // A concurrent identical transaction is a contract no-op without an event.
                // Reconcile the original record instead of treating its no-op receipt as tampering.
                if (chain.matches(claimed, found) && !chain.eventMatches(claimed, receipt))
                    receipt =
                            chain.recoverReceipt(
                                    claimed, found.recordedBlock(), () -> touch(claimed));
            }
            chain.validateReceipt(claimed, receipt);
            if (!chain.matches(claimed, found))
                throw new WeBaseClient.ChainError("CHAIN_CONTENT_CONFLICT", true);
            if (WeBaseClient.number(receipt.get("blockNumber")) != found.recordedBlock())
                throw new WeBaseClient.ChainError("RECEIPT_MISMATCH", true);
            touch(claimed);
            confirm(claimed, receipt, found);
        } catch (WeBaseClient.ChainError error) {
            failed(claimed, error);
        } catch (RuntimeException error) {
            failed(claimed, new WeBaseClient.ChainError("EVIDENCE_PROCESSING_FAILED", false));
        }
        return true;
    }

    private void touch(Map<String, Object> row) {
        if (mapper.renew(
                        Timestamp.from(Instant.now().plusSeconds(120)),
                        now(),
                        row.get("archive_id").toString(),
                        row.get("lease_token").toString())
                != 1) throw new WeBaseClient.ChainError("LEASE_LOST", false);
    }

    private void confirm(
            Map<String, Object> row, Map<String, Object> receipt, WeBaseClient.ChainRecord found) {
        tx.executeWithoutResult(
                status -> {
                    int changed =
                            mapper.confirm(
                                    receipt.get("transactionHash").toString(),
                                    found.recordedBlock(),
                                    Timestamp.from(Instant.ofEpochMilli(found.recordedAt())),
                                    Values.encode(receipt),
                                    now(),
                                    row.get("archive_id").toString(),
                                    row.get("lease_token").toString());
                    if (changed == 1)
                        access.audit(
                                "SYSTEM",
                                "ARCHIVE_EVIDENCE_CONFIRMED",
                                text(row.get("archive_id")));
                });
    }

    private void failed(Map<String, Object> row, WeBaseClient.ChainError error) {
        int attempts = ((Number) row.get("attempts")).intValue();
        boolean terminal = error.terminal || attempts >= 5;
        long delay = new long[] {10, 30, 120, 600, 1800}[Math.min(attempts - 1, 4)];
        String message =
                switch (error.code) {
                    case "CHAIN_CONTENT_CONFLICT", "RECEIPT_MISMATCH" -> "链上记录或交易凭据与归档不一致，已停止自动提交";
                    case "FILE_INTEGRITY_FAILED", "EVIDENCE_INTEGRITY_FAILED" ->
                            "归档材料完整性核验失败，已停止自动提交";
                    case "CHAIN_ID_MISMATCH", "UNSUPPORTED_CHAIN_CRYPTO" -> "目标链配置与预期不一致，已停止自动提交";
                    case "TRANSACTION_REVERTED" -> "合约拒绝交易，请检查账户与部署配置";
                    default -> terminal ? "存证暂未确认，自动重试次数已用尽，可人工重试" : "暂未确认链上结果，将先查询记录再重试";
                };
        tx.executeWithoutResult(
                status -> {
                    int changed =
                            mapper.fail(
                                    terminal ? "FAILED" : "PENDING",
                                    Timestamp.from(Instant.now().plusSeconds(delay)),
                                    error.code,
                                    message,
                                    now(),
                                    row.get("archive_id").toString(),
                                    row.get("lease_token").toString());
                    if (changed == 1)
                        access.audit(
                                "SYSTEM",
                                terminal ? "ARCHIVE_EVIDENCE_FAILED" : "ARCHIVE_EVIDENCE_DEFERRED",
                                text(row.get("archive_id")));
                });
    }

    private static Timestamp now() {
        return Timestamp.from(Instant.now().truncatedTo(java.time.temporal.ChronoUnit.MILLIS));
    }
}
