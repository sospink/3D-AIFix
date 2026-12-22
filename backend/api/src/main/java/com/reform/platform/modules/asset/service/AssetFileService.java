package com.reform.platform.modules.asset.service;

import com.reform.platform.common.Values;
import com.reform.platform.infrastructure.storage.ObjectStorageService;
import com.reform.platform.modules.asset.mapper.AssetFileMapper;
import com.reform.platform.modules.project.service.DownloadPolicyService;
import com.reform.platform.modules.repair.service.WorkflowService;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.server.ResponseStatusException;

/**
 * Object/file metadata persistence with rollback compensation and current download authorization.
 */
@Service
public class AssetFileService {
    private final AssetFileMapper assetFileMapper;
    private final ObjectStorageService storage;
    private final DownloadPolicyService downloads;
    private final AssetQueryService queries;

    public AssetFileService(
            AssetFileMapper assetFileMapper,
            ObjectStorageService storage,
            DownloadPolicyService downloads,
            AssetQueryService queries) {
        this.assetFileMapper = assetFileMapper;
        this.storage = storage;
        this.downloads = downloads;
        this.queries = queries;
    }

    public WorkflowService.Download download(String fileId, String user) {
        var rows = assetFileMapper.findPublishedFile(fileId);
        if (rows.isEmpty()) throw Values.missing();
        var row = rows.getFirst();
        queries.asset(row.get("asset_id").toString(), user);
        downloads.requireFile(fileId, user);
        var input = storage.open(row.get("object_key").toString());
        try {
            downloads.requireFile(fileId, user);
        } catch (RuntimeException e) {
            try {
                input.close();
            } catch (java.io.IOException close) {
                e.addSuppressed(close);
            }
            throw e;
        }
        return new WorkflowService.Download(
                row.get("original_name").toString(),
                row.get("format_name").toString(),
                ((Number) row.get("byte_size")).longValue(),
                input);
    }

    public String saveFile(
            String asset,
            String version,
            String task,
            String lease,
            String role,
            ModelFiles.FileData data,
            boolean published) {
        String id = id(),
                key = (published ? "source/" : "tasks/") + asset + "/" + id + "." + data.format();
        try {
            storage.put(key, data.source(), data.size(), "application/octet-stream");
        } catch (Exception error) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "对象存储写入失败");
        }
        if (TransactionSynchronizationManager.isSynchronizationActive())
            TransactionSynchronizationManager.registerSynchronization(
                    new TransactionSynchronization() {
                        public void afterCompletion(int status) {
                            if (status == STATUS_ROLLED_BACK) {
                                try {
                                    storage.delete(key);
                                } catch (Exception ignored) {
                                    /* Retain failure for object retention cleanup. */
                                }
                            }
                        }
                    });
        assetFileMapper.insertAssetFile(
                id,
                asset,
                version,
                task,
                lease,
                role,
                data.name(),
                data.format(),
                data.size(),
                data.sha256(),
                key,
                published,
                now());
        return id;
    }

    private static String id() {
        return UUID.randomUUID().toString();
    }

    private static Timestamp now() {
        return Timestamp.from(Instant.now());
    }
}
