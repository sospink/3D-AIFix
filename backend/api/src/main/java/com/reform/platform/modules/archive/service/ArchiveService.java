package com.reform.platform.modules.archive.service;

import com.reform.platform.common.Values;
import com.reform.platform.modules.archive.mapper.ArchiveMapper;
import com.reform.platform.modules.asset.service.AssetQueryService;
import com.reform.platform.modules.auth.service.Access;
import com.reform.platform.modules.blockchain.service.ArchiveEvidenceService;
import com.reform.platform.modules.project.service.DownloadPolicyService;
import com.reform.platform.modules.task.mapper.TaskRunMapper;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Immutable archive snapshots and history queries; chain submission remains outside the adopt
 * transaction.
 */
@Service
public class ArchiveService {
    private final ArchiveMapper archiveMapper;
    private final TaskRunMapper taskRunMapper;
    private final Access access;
    private final DownloadPolicyService downloads;
    private final ArchiveEvidenceService evidence;
    private final AssetQueryService queries;

    public ArchiveService(
            ArchiveMapper archiveMapper,
            TaskRunMapper taskRunMapper,
            Access access,
            DownloadPolicyService downloads,
            ArchiveEvidenceService evidence,
            AssetQueryService queries) {
        this.archiveMapper = archiveMapper;
        this.taskRunMapper = taskRunMapper;
        this.access = access;
        this.downloads = downloads;
        this.evidence = evidence;
        this.queries = queries;
    }

    /**
     * Joins review transaction so archive and evidence task either both exist or neither exists.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public String create(
            Map<String, Object> asset,
            Map<String, Object> version,
            String decisionId,
            String decision,
            String note,
            String user) {
        String assetId = asset.get("id").toString();
        String versionId = version.get("id").toString();
        String archiveId = UUID.randomUUID().toString();
        Map<String, Object> manifest = new LinkedHashMap<>();
        asset.put("status", "ARCHIVED");
        asset.put("adoptedVersionId", versionId);
        version.put("status", "ADOPTED");
        manifest.put("schemaVersion", 1);
        manifest.put("asset", asset);
        manifest.put("candidate", queries.version(version));
        manifest.put(
                "decision",
                Map.of("id", decisionId, "decision", decision, "note", note, "decidedBy", user));
        var task = taskRunMapper.findExecutionTask((String) (version.get("task_id")));
        if (!task.isEmpty()) {
            var raw = task.getFirst();
            manifest.put("execution", executionSnapshot(raw));
            if (raw.get("plan_id") != null) {
                var approvedPlan = queries.plan(raw.get("plan_id").toString(), user);
                manifest.put("plan", approvedPlan);
                manifest.put("contextSnapshot", approvedPlan.get("contextSnapshot"));
                manifest.put("templateSnapshot", approvedPlan.get("templateSnapshot"));
                var planning =
                        taskRunMapper.findPlanningTask((String) (approvedPlan.get("taskId")));
                if (!planning.isEmpty())
                    manifest.put("planningExecution", executionSnapshot(planning.getFirst()));
            }
        }
        manifest.put(
                "input",
                queries.version(queries.versionRow(version.get("source_version_id").toString())));
        List<Map<String, Object>> ancestry = new ArrayList<>();
        Map<String, Object> ancestor =
                queries.versionRow(version.get("source_version_id").toString());
        for (int depth = 0; depth < 64; depth++) {
            var lineage = queries.version(ancestor);
            lineage.remove("analysis");
            lineage.remove("quality");
            ancestry.add(lineage);
            if (ancestor.get("kind").equals("SOURCE")) {
                manifest.put("source", queries.version(ancestor));
                break;
            }
            if (ancestor.get("source_version_id") == null) throw Values.conflict("版本缺少原始来源");
            ancestor = queries.versionRow(ancestor.get("source_version_id").toString());
        }
        if (!manifest.containsKey("source")) throw Values.conflict("版本来源链过长");
        manifest.put("ancestry", ancestry);
        manifest.put("archivedAt", Instant.now().toString());
        archiveMapper.insertArchive(
                archiveId,
                assetId,
                (String) (asset.get("projectId")),
                versionId,
                decisionId,
                Values.encode(manifest),
                user,
                now());
        evidence.onArchived(
                archiveId,
                asset.get("projectId").toString(),
                assetId,
                versionId,
                decisionId,
                user,
                manifest);
        return archiveId;
    }

    public Map<String, Object> archives(
            String projectId, String q, int page, int size, String status, String user) {
        access.view(projectId, user);
        Values.page(page);
        Values.size(size);
        if (!java.util.Set.of("", "NOT_REQUESTED", "PENDING", "PROCESSING", "FAILED", "CONFIRMED")
                .contains(status)) throw Values.bad("未知存证状态");
        Long total = archiveMapper.countArchives(projectId, Values.like(q), status);
        var rows =
                archiveMapper.findArchivesPage(
                        projectId, Values.like(q), status, size, (page - 1) * size);
        return Values.page(Values.camelList(rows), total, page, size);
    }

    public Map<String, Object> archive(String id, String user) {
        var rows = archiveMapper.findArchive(id);
        if (rows.isEmpty()) throw Values.missing();
        access.view(rows.getFirst().get("project_id").toString(), user);
        downloads.require(rows.getFirst().get("project_id").toString(), "ARCHIVE", user);
        var result = Values.camel(rows.getFirst());
        result.put("manifest", Values.object(rows.getFirst().get("manifest_json")));
        result.remove("manifestJson");
        return result;
    }

    private static Map<String, Object> executionSnapshot(Map<String, Object> row) {
        Map<String, Object> snapshot = new LinkedHashMap<>();
        for (String key :
                List.of(
                        "id",
                        "task_type",
                        "status",
                        "attempt",
                        "created_at",
                        "updated_at",
                        "worker_id",
                        "owner_username"))
            if (row.get(key) != null) snapshot.putAll(Values.camel(Map.of(key, row.get(key))));
        snapshot.put("payload", Values.object(row.get("payload")));
        snapshot.put("result", Values.object(row.get("result_json")));
        return snapshot;
    }

    private static Timestamp now() {
        return Timestamp.from(Instant.now());
    }
}
