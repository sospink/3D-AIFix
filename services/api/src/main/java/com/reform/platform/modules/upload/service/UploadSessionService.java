package com.reform.platform.modules.upload.service;

import com.reform.platform.common.Values;
import com.reform.platform.infrastructure.storage.ObjectStorageService;
import com.reform.platform.modules.asset.domain.ModelLimits;
import com.reform.platform.modules.auth.service.Access;
import com.reform.platform.modules.repair.service.WorkflowService;
import com.reform.platform.modules.upload.domain.UploadStatus;
import com.reform.platform.modules.upload.dto.UploadCreateRequest;
import com.reform.platform.modules.upload.entity.UploadChunkEntity;
import com.reform.platform.modules.upload.entity.UploadSessionEntity;
import com.reform.platform.modules.upload.mapper.UploadSessionMapper;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;

/** Persistent, bounded upload sessions. Project -> session is the common write lock order. */
@Service
public class UploadSessionService {
    public static final int CHUNK_BYTES = 8 * 1024 * 1024;
    public static final long MAX_BYTES = ModelLimits.MAX_FILE_BYTES;
    private static final Set<String> STATUSES =
            java.util.stream.Stream.concat(
                            java.util.stream.Stream.of("ALL"),
                            java.util.Arrays.stream(UploadStatus.values()).map(Enum::name))
                    .collect(java.util.stream.Collectors.toUnmodifiableSet());
    private static final Logger log = LoggerFactory.getLogger(UploadSessionService.class);
    private final UploadSessionMapper mapper;
    private final Access access;
    private final ObjectStorageService storage;
    private final WorkflowService flow;
    private final TransactionTemplate cleanupTransaction;
    private final TransactionTemplate chunkTransaction;

    public UploadSessionService(
            UploadSessionMapper mapper,
            Access access,
            ObjectStorageService storage,
            WorkflowService flow,
            PlatformTransactionManager manager) {
        this.mapper = mapper;
        this.access = access;
        this.storage = storage;
        this.flow = flow;
        cleanupTransaction = new TransactionTemplate(manager);
        cleanupTransaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        cleanupTransaction.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
        chunkTransaction = new TransactionTemplate(manager);
        chunkTransaction.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Map<String, Object> create(Map<String, Object> input, String user) {
        var request = UploadCreateRequest.parse(input, MAX_BYTES);
        String project = request.projectId(),
                name = request.name(),
                filename = request.filename(),
                format = request.format();
        String units = request.units(),
                upAxis = request.upAxis(),
                key = request.idempotencyKey(),
                hash = request.sha256();
        long bytes = request.sizeBytes();
        access.lockProject(project);
        access.edit(project, user);
        Map<String, Object> metadata = new LinkedHashMap<>();
        metadata.put("name", name);
        metadata.put("filename", filename);
        metadata.put("sizeBytes", bytes);
        metadata.put("sha256", hash);
        metadata.put("units", units);
        metadata.put("upAxis", upAxis);
        if (!request.sourceType().equals("LOCAL_IMPORT"))
            metadata.put("sourceType", request.sourceType());
        String fingerprint =
                digest(Values.encode(metadata).getBytes(java.nio.charset.StandardCharsets.UTF_8));
        var previous = mapper.lockIdempotent(project, user, key);
        if (!previous.isEmpty()) {
            var row = previous.getFirst();
            if (!fingerprint.equals(row.get("metadata_sha256")))
                throw Values.conflict("相同幂等键不能用于不同文件或导入配置");
            return response(row);
        }
        // Project lock alone does not serialize sessions in different projects; the user row caps
        // total temporary storage.
        mapper.lockOwner(user);
        if (mapper.countOpen(user, now()) >= 10) throw Values.conflict("最多保留10个未完成上传，请先继续或取消已有上传");
        String id = UUID.randomUUID().toString();
        Instant created = Instant.now();
        int count = (int) ((bytes + CHUNK_BYTES - 1) / CHUNK_BYTES);
        var session = new UploadSessionEntity();
        session.id = id;
        session.projectId = project;
        session.createdBy = user;
        session.idempotencyKey = key;
        session.metadataSha256 = fingerprint;
        session.assetName = name;
        session.filename = filename;
        session.formatName = format;
        session.sizeBytes = bytes;
        session.sha256 = hash;
        session.units = units;
        session.upAxis = upAxis;
        session.sourceType = request.sourceType();
        session.chunkSizeBytes = CHUNK_BYTES;
        session.chunkCount = count;
        session.status = UploadStatus.OPEN.name();
        session.createdAt = Timestamp.from(created);
        session.updatedAt = Timestamp.from(created);
        session.expiresAt = Timestamp.from(created.plusSeconds(24 * 60 * 60));
        mapper.insert(session);
        access.audit(user, "UPLOAD_SESSION_CREATED", id);
        return response(row(id));
    }

    public Map<String, Object> list(
            String project, String status, int page, int size, String user) {
        access.view(project, user);
        Values.page(page);
        Values.size(size);
        if (!STATUSES.contains(status))
            throw Values.bad("上传状态必须为ALL、OPEN、COMPLETED、CANCELLED或EXPIRED");
        Timestamp current = now();
        long total = mapper.countMatching(project, user, status, current);
        var sessions = mapper.findMatching(project, user, status, current, size, (page - 1) * size);
        return Values.page(sessions.stream().map(this::response).toList(), total, page, size);
    }

    public Map<String, Object> get(String id, String user) {
        return response(owned(id, user, false));
    }

    public Map<String, Object> chunk(
            String id, int index, String suppliedHash, MultipartFile file, String user) {
        // No transaction is held while committing the durable intent. In particular,
        // ten concurrent outer transactions must not each wait for an eleventh pool connection.
        var initial = owned(id, user, false);
        requireOpen(initial);
        int count = ((Number) initial.get("chunk_count")).intValue();
        if (index < 0 || index >= count) throw Values.bad("分块索引超出本次文件范围");
        long total = ((Number) initial.get("size_bytes")).longValue();
        int expected = (int) Math.min(CHUNK_BYTES, total - (long) index * CHUNK_BYTES);
        if (file.getSize() != expected) throw Values.bad("分块字节数与上传会话不符");
        String hash = hash(suppliedHash);
        byte[] bytes;
        try {
            bytes = file.getBytes();
        } catch (IOException error) {
            throw Values.bad("无法读取分块");
        }
        if (bytes.length != expected || !digest(bytes).equals(hash))
            throw Values.bad("分块SHA-256校验失败");
        String object = "upload-staging/" + id + "/" + index + "-" + UUID.randomUUID();
        // A durable intent survives process loss between S3 put and the chunk transaction commit.
        cleanupTransaction.executeWithoutResult(
                transaction -> mapper.insertIntent(object, id, now()));
        try {
            return chunkTransaction.execute(
                    transaction -> {
                        var row = owned(id, user, true);
                        access.edit(row.get("project_id").toString(), user);
                        requireOpen(row);
                        var saved = mapper.findChunk(id, index);
                        if (!saved.isEmpty()) {
                            var original = saved.getFirst();
                            if (!hash.equals(original.get("sha256"))
                                    || ((Number) original.get("size_bytes")).intValue() != expected)
                                throw Values.conflict("已登记分块不能替换为不同内容，请创建新的上传会话");
                            return response(row);
                        }
                        // The durable intent was committed before waiting for the project lock.
                        // A very old waiting request may have been reclaimed; never write an
                        // object unless its already-committed recovery record still exists.
                        if (mapper.countIntent(object, id) != 1)
                            throw Values.conflict("本次分块上传等待过久，请重试此分块");
                        storage.put(object, bytes, "application/octet-stream");
                        var chunk = new UploadChunkEntity();
                        chunk.sessionId = id;
                        chunk.chunkIndex = index;
                        chunk.sizeBytes = (long) expected;
                        chunk.sha256 = hash;
                        chunk.objectKey = object;
                        chunk.createdAt = now();
                        mapper.insertChunk(chunk);
                        mapper.markChunkSaved(now(), id);
                        return response(row(id));
                    });
        } finally {
            // Reclaim only this finished attempt. Other requests may have durable
            // intents but still be waiting to enter their project/session transaction.
            cleanQuietly(id, object);
        }
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Map<String, Object> complete(String id, String user) {
        var row = owned(id, user, true);
        if (UploadStatus.COMPLETED.matches(row.get("status"))) return completedAsset(row, user);
        access.edit(row.get("project_id").toString(), user);
        requireOpen(row);
        var chunks = mapper.findChunks(id);
        if (chunks.size() != ((Number) row.get("chunk_count")).intValue())
            throw Values.conflict("尚有分块未上传，请先继续上传");
        long length = ((Number) row.get("size_bytes")).longValue();
        java.nio.file.Path temp = null;
        try {
            temp = Files.createTempFile("reform-upload-", ".mesh");
            var digest = MessageDigest.getInstance("SHA-256");
            try (var out =
                    new java.security.DigestOutputStream(Files.newOutputStream(temp), digest)) {
                long offset = 0;
                for (int index = 0; index < chunks.size(); index++) {
                    var item = chunks.get(index);
                    if (((Number) item.get("chunk_index")).intValue() != index)
                        throw Values.conflict("分块清单不完整");
                    long expected = ((Number) item.get("size_bytes")).longValue();
                    if (expected < 1 || expected > CHUNK_BYTES || expected > length - offset)
                        throw Values.conflict("分块长度不符合声明");
                    try (var stored = storage.open(item.get("object_key").toString())) {
                        var actual =
                                com.reform.platform.common.StreamDigest.copy(stored, out, expected);
                        if (actual.size() != expected
                                || !actual.sha256().equals(item.get("sha256")))
                            throw Values.conflict("已存储分块完整性检查失败，请取消本次会话并重新上传");
                        offset += actual.size();
                    } catch (com.reform.platform.common.StreamDigest.ExcessLength e) {
                        throw Values.conflict("已存储分块长度校验失败");
                    }
                }
                if (offset != length
                        || !HexFormat.of().formatHex(digest.digest()).equals(row.get("sha256")))
                    throw Values.bad("完整文件SHA-256校验失败，未创建资产");
            }
            var asset =
                    flow.upload(
                            row.get("project_id").toString(),
                            row.get("asset_name").toString(),
                            row.get("units").toString(),
                            row.get("up_axis").toString(),
                            new DiskFile(row.get("filename").toString(), temp, length),
                            row.get("source_type") == null
                                    ? "LOCAL_IMPORT"
                                    : row.get("source_type").toString(),
                            user);
            mapper.markCompleted(
                    asset.get("id").toString(), asset.get("taskId").toString(), now(), id);
            access.audit(user, "UPLOAD_SESSION_COMPLETED", id);
            return asset;
        } catch (IOException e) {
            throw new java.io.UncheckedIOException(e);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        } finally {
            if (temp != null)
                try {
                    Files.deleteIfExists(temp);
                } catch (IOException e) {
                    temp.toFile().deleteOnExit();
                }
        }
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void cancel(String id, String user) {
        var row = owned(id, user, true);
        access.edit(row.get("project_id").toString(), user);
        if (UploadStatus.COMPLETED.matches(row.get("status")))
            throw Values.conflict("上传已完成，不能取消已生成的资产");
        if (UploadStatus.CANCELLED.matches(row.get("status"))
                || UploadStatus.EXPIRED.matches(status(row))) return;
        mapper.changeStatus(UploadStatus.CANCELLED.name(), now(), id);
        access.audit(user, "UPLOAD_SESSION_CANCELLED", id);
    }

    private Map<String, Object> completedAsset(Map<String, Object> row, String user) {
        var asset = flow.detail(row.get("asset_id").toString(), user);
        asset.put("taskId", row.get("task_id"));
        return asset;
    }

    private Map<String, Object> owned(String id, String user, boolean lock) {
        var initial = row(id);
        if (!user.equals(initial.get("created_by"))) throw Values.missing();
        String project = initial.get("project_id").toString();
        if (lock) access.lockProject(project);
        access.view(project, user);
        if (!lock) return initial;
        var rows = mapper.findSession(id, true);
        if (rows.isEmpty()) throw Values.missing();
        return rows.getFirst();
    }

    private Map<String, Object> row(String id) {
        var rows = mapper.findSession(id, false);
        if (rows.isEmpty()) throw Values.missing();
        return rows.getFirst();
    }

    private String status(Map<String, Object> row) {
        return UploadStatus.OPEN.matches(row.get("status"))
                        && !((Timestamp) row.get("expires_at")).toInstant().isAfter(Instant.now())
                ? UploadStatus.EXPIRED.name()
                : row.get("status").toString();
    }

    private void requireOpen(Map<String, Object> row) {
        if (!UploadStatus.OPEN.matches(status(row)))
            throw Values.conflict("上传会话已完成、取消或过期，请创建新的上传会话");
    }

    private Map<String, Object> response(Map<String, Object> row) {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("id", row.get("id"));
        result.put("projectId", row.get("project_id"));
        result.put("name", row.get("asset_name"));
        result.put("filename", row.get("filename"));
        result.put("sizeBytes", row.get("size_bytes"));
        result.put("sha256", row.get("sha256"));
        result.put("units", row.get("units"));
        result.put("upAxis", row.get("up_axis"));
        result.put(
                "sourceType",
                row.get("source_type") == null ? "LOCAL_IMPORT" : row.get("source_type"));
        result.put("status", status(row));
        result.put("chunkSizeBytes", row.get("chunk_size_bytes"));
        result.put("chunkCount", row.get("chunk_count"));
        var chunks = mapper.findChunks(row.get("id").toString());
        result.put(
                "uploadedChunks",
                chunks.stream()
                        .map(
                                item ->
                                        Map.of(
                                                "index",
                                                item.get("chunk_index"),
                                                "sizeBytes",
                                                item.get("size_bytes"),
                                                "sha256",
                                                item.get("sha256")))
                        .toList());
        result.put(
                "uploadedBytes",
                chunks.stream()
                        .mapToLong(item -> ((Number) item.get("size_bytes")).longValue())
                        .sum());
        result.put("assetId", row.get("asset_id"));
        result.put("taskId", row.get("task_id"));
        for (String field : List.of("created", "updated", "expires"))
            result.put(field + "At", ((Timestamp) row.get(field + "_at")).toInstant().toString());
        return result;
    }

    @Scheduled(initialDelay = 60000, fixedDelay = 60000)
    public void cleanupExpired() {
        var ids = mapper.findCleanupSessions(now(), Timestamp.from(Instant.now().minusSeconds(60)));
        ids.forEach(this::cleanQuietly);
    }

    private void cleanQuietly(String id) {
        cleanQuietly(id, null);
    }

    private void cleanQuietly(String id, String finishedObject) {
        try {
            cleanupTransaction.executeWithoutResult(
                    transaction -> {
                        var initial = mapper.locateProject(id);
                        if (initial.isEmpty()) return;
                        // Deleted projects still need bounded staging cleanup, without granting any
                        // business access.
                        mapper.lockProjectIncludingDeleted(
                                initial.getFirst().get("project_id").toString());
                        var rows = mapper.findSession(id, true);
                        if (rows.isEmpty()) return;
                        var row = rows.getFirst();
                        if (UploadStatus.EXPIRED.matches(status(row))
                                && UploadStatus.OPEN.matches(row.get("status"))) {
                            mapper.changeStatus(UploadStatus.EXPIRED.name(), now(), id);
                            access.audit(
                                    row.get("created_by").toString(), "UPLOAD_SESSION_EXPIRED", id);
                        }
                        boolean terminal =
                                !UploadStatus.OPEN.matches(row.get("status"))
                                        || UploadStatus.EXPIRED.matches(status(row));
                        if (terminal) {
                            for (var chunk : mapper.findChunks(id))
                                storage.delete(chunk.get("object_key").toString());
                            for (String key : mapper.findIntentKeys(id)) {
                                storage.delete(key);
                                mapper.deleteIntent(key);
                            }
                            mapper.markCleaned(id);
                        } else {
                            // The lock excludes active writers, but not requests waiting for the
                            // lock after registering an intent. Immediate cleanup owns only its
                            // own finished attempt; periodic cleanup uses age plus the writer's
                            // mandatory pre-put intent recheck above as the crash-safety barrier.
                            List<String> abandoned =
                                    mapper.abandonedIntentKeys(
                                            id,
                                            finishedObject,
                                            Timestamp.from(Instant.now().minusSeconds(60)));
                            for (String key : abandoned) {
                                storage.delete(key);
                                mapper.deleteIntent(key);
                            }
                        }
                    });
        } catch (Exception error) {
            log.warn(
                    "Upload staging cleanup deferred for session {} ({})",
                    id,
                    error.getClass().getSimpleName());
        }
    }

    private static String hash(Object value) {
        if (!(value instanceof String hash) || !hash.matches("[a-fA-F0-9]{64}"))
            throw Values.bad("SHA-256必须为64位十六进制");
        return hash.toLowerCase(Locale.ROOT);
    }

    private static Timestamp now() {
        return Timestamp.from(Instant.now());
    }

    static String digest(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    private record DiskFile(String filename, java.nio.file.Path path, long size)
            implements MultipartFile {
        public String getName() {
            return "file";
        }

        public String getOriginalFilename() {
            return filename;
        }

        public String getContentType() {
            return "application/octet-stream";
        }

        public boolean isEmpty() {
            return size == 0;
        }

        public long getSize() {
            return size;
        }

        public byte[] getBytes() throws IOException {
            return Files.readAllBytes(path);
        }

        public InputStream getInputStream() throws IOException {
            return Files.newInputStream(path);
        }

        public void transferTo(File target) throws IOException {
            Files.copy(path, target.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING);
        }
    }
}
