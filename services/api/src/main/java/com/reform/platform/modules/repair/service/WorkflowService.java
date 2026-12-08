package com.reform.platform.modules.repair.service;

import com.reform.platform.modules.archive.service.ArchiveService;
import com.reform.platform.modules.asset.service.AssetFileService;
import com.reform.platform.modules.asset.service.AssetMutationService;
import com.reform.platform.modules.asset.service.AssetQueryService;
import com.reform.platform.modules.review.service.CandidateReviewService;
import com.reform.platform.modules.task.service.TaskArtifactService;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

/** Compatibility facade; delegates each operation to its owning business service. */
@Service
public class WorkflowService {
    private final AssetQueryService queries;
    private final ArchiveService archives;
    private final AssetFileService files;
    private final AssetMutationService assets;
    private final RepairPlanService plans;
    private final TaskArtifactService artifacts;
    private final CandidateReviewService reviews;

    public WorkflowService(
            AssetQueryService queries,
            ArchiveService archives,
            AssetFileService files,
            AssetMutationService assets,
            RepairPlanService plans,
            TaskArtifactService artifacts,
            CandidateReviewService reviews) {
        this.queries = queries;
        this.archives = archives;
        this.files = files;
        this.assets = assets;
        this.plans = plans;
        this.artifacts = artifacts;
        this.reviews = reviews;
    }

    public record Download(String name, String format, long size, java.io.InputStream input) {
        public byte[] bytes() {
            try (input) {
                return input.readAllBytes();
            } catch (java.io.IOException e) {
                throw new java.io.UncheckedIOException(e);
            }
        }
    }

    public Map<String, Object> asset(String id, String user) {
        return queries.asset(id, user);
    }

    public Map<String, Object> list(String projectId, String q, int page, int size, String user) {
        return queries.list(projectId, q, page, size, user);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Map<String, Object> upload(
            String projectId,
            String name,
            String units,
            String upAxis,
            MultipartFile file,
            String user) {
        return assets.upload(projectId, name, units, upAxis, file, user);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Map<String, Object> upload(
            String projectId,
            String name,
            String units,
            String upAxis,
            MultipartFile file,
            String sourceType,
            String user) {
        return assets.upload(projectId, name, units, upAxis, file, sourceType, user);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Map<String, Object> uploadVersion(
            String assetId, String units, String upAxis, MultipartFile file, String user) {
        return assets.uploadVersion(assetId, units, upAxis, file, user).toLegacyMap();
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Map<String, Object> rename(String assetId, String name, String user) {
        return assets.rename(assetId, name, user);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void deleteAsset(String assetId, String user) {
        assets.deleteAsset(assetId, user);
    }

    public Map<String, Object> detail(String assetId, String user) {
        return queries.detail(assetId, user);
    }

    public Map<String, Object> version(Map<String, Object> row) {
        return queries.version(row);
    }

    public Map<String, Object> fileRow(Map<String, Object> row) {
        return queries.fileRow(row);
    }

    public Download download(String fileId, String user) {
        return files.download(fileId, user);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Map<String, Object> analyze(String assetId, String user) {
        return assets.analyze(assetId, user).toLegacyMap();
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Map<String, Object> createPlan(String assetId, String goal, String user) {
        return plans.createPlan(assetId, goal, user).toLegacyMap();
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Map<String, Object> createPlan(
            String assetId, String goal, String templateId, Object templateRevision, String user) {
        return plans.createPlan(assetId, goal, templateId, templateRevision, user).toLegacyMap();
    }

    public Map<String, Object> plan(String id, String user) {
        return queries.plan(id, user);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Map<String, Object> approve(
            String planId, boolean confirmed, Map<String, Object> parameters, String user) {
        return plans.approve(planId, confirmed, parameters, user).toLegacyMap();
    }

    public Map<String, Object> requireLease(String taskId, String leaseToken, Set<String> types) {
        return artifacts.requireLease(taskId, leaseToken, types);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Download taskInput(String taskId, String lease) {
        return artifacts.taskInput(taskId, lease);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Map<String, Object> artifact(
            String taskId, String lease, String role, MultipartFile file) {
        return artifacts.artifact(taskId, lease, role, file).toLegacyMap();
    }

    public void publish(Map<String, Object> task, String lease, Map<String, Object> result) {
        artifacts.publish(task, lease, result);
    }

    public void failed(Map<String, Object> task, String state) {
        artifacts.failed(task, state);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Map<String, Object> decide(
            String assetId, String versionId, String decision, String note, String user) {
        return reviews.decide(assetId, versionId, decision, note, user).toLegacyMap();
    }

    public Map<String, Object> archives(
            String projectId, String q, int page, int size, String status, String user) {
        return archives.archives(projectId, q, page, size, status, user);
    }

    public Map<String, Object> archive(String id, String user) {
        return archives.archive(id, user);
    }
}
