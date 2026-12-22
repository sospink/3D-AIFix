package com.reform.platform.modules.asset.service;

import com.reform.platform.common.Values;
import com.reform.platform.modules.archive.mapper.ArchiveMapper;
import com.reform.platform.modules.asset.entity.AssetEntity;
import com.reform.platform.modules.asset.mapper.AssetMapper;
import com.reform.platform.modules.asset.mapper.AssetVersionMapper;
import com.reform.platform.modules.asset.vo.WorkflowResults.TaskReference;
import com.reform.platform.modules.asset.vo.WorkflowResults.VersionUploaded;
import com.reform.platform.modules.auth.service.Access;
import com.reform.platform.modules.repair.mapper.RepairPlanMapper;
import com.reform.platform.modules.task.domain.TaskStatus;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

/** Asset lifecycle commands; project and asset locks are held by the outer business transaction. */
@Service
public class AssetMutationService {
    private final AssetMapper assetMapper;
    private final AssetVersionMapper assetVersionMapper;
    private final RepairPlanMapper repairPlanMapper;
    private final ArchiveMapper archiveMapper;
    private final Access access;
    private final AssetQueryService queries;
    private final AssetFileService files;
    private final WorkflowQueueService queueService;

    public AssetMutationService(
            AssetMapper assetMapper,
            AssetVersionMapper assetVersionMapper,
            RepairPlanMapper repairPlanMapper,
            ArchiveMapper archiveMapper,
            Access access,
            AssetQueryService queries,
            AssetFileService files,
            WorkflowQueueService queueService) {
        this.assetMapper = assetMapper;
        this.assetVersionMapper = assetVersionMapper;
        this.repairPlanMapper = repairPlanMapper;
        this.archiveMapper = archiveMapper;
        this.access = access;
        this.queries = queries;
        this.files = files;
        this.queueService = queueService;
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Map<String, Object> upload(
            String projectId,
            String name,
            String units,
            String upAxis,
            MultipartFile file,
            String user) {
        return upload(projectId, name, units, upAxis, file, "LOCAL_IMPORT", user);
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
        access.lockProject(projectId);
        access.edit(projectId, user);
        validateUnits(units, upAxis);
        if (!Set.of("SCAN", "LOCAL_IMPORT").contains(sourceType)) throw Values.bad("模型来源不支持");
        if (name == null || name.isBlank() || name.length() > 160)
            throw Values.bad("资产名称不能为空且最多160字");
        ModelFiles.FileData data = ModelFiles.read(file, Set.of("obj", "stl", "glb", "ply", "zip"));
        if (data.format().equals("glb")) {
            units = "m";
            upAxis = "Y";
        }
        String assetId = id(), versionId = id();
        var asset =
                AssetEntity.source(
                        assetId,
                        projectId,
                        name.trim(),
                        units,
                        upAxis,
                        versionId,
                        user,
                        now(),
                        now());
        asset.setSourceType(sourceType);
        assetMapper.insert(asset);
        assetVersionMapper.insertSourceVersion(versionId, assetId, units, upAxis, now());
        files.saveFile(assetId, versionId, null, null, "source", data, true);
        String taskId =
                queueService.queue(
                        "ANALYZE_MODEL",
                        user,
                        projectId,
                        assetId,
                        versionId,
                        null,
                        queries.inputPayload(versionId));
        access.audit(user, "ASSET_UPLOADED", assetId);
        var result = queries.detail(assetId, user);
        result.put("taskId", taskId);
        return result;
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public VersionUploaded uploadVersion(
            String assetId, String units, String upAxis, MultipartFile file, String user) {
        var asset = queries.lockAsset(assetId, user);
        access.edit(asset.get("projectId").toString(), user);
        validateUnits(units, upAxis);
        if (queries.activeTask(assetId)) throw Values.conflict("资产仍有运行中的任务");
        ModelFiles.FileData data = ModelFiles.read(file, Set.of("obj", "stl", "glb", "ply", "zip"));
        String version = id();
        if (data.format().equals("glb")) {
            units = "m";
            upAxis = "Y";
        }
        assetVersionMapper.insertSourceVersionForUpload(version, assetId, units, upAxis, now());
        files.saveFile(assetId, version, null, null, "source", data, true);
        assetMapper.updateCurrentSource(version, units, upAxis, now(), assetId);
        repairPlanMapper.invalidateAssetPlans(assetId);
        String task =
                queueService.queue(
                        "ANALYZE_MODEL",
                        user,
                        asset.get("projectId").toString(),
                        assetId,
                        version,
                        null,
                        queries.inputPayload(version));
        access.audit(user, "ASSET_VERSION_UPLOADED", assetId);
        return new VersionUploaded(version, task, "ANALYZING");
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Map<String, Object> rename(String assetId, String name, String user) {
        var asset = queries.asset(assetId, user);
        access.edit(asset.get("projectId").toString(), user);
        if (name == null || name.isBlank() || name.length() > 160)
            throw Values.bad("资产名称不能为空且最多160字");
        assetMapper.renameAsset(name.trim(), now(), assetId);
        access.audit(user, "ASSET_RENAMED", assetId);
        return queries.detail(assetId, user);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void deleteAsset(String assetId, String user) {
        var asset = queries.lockAsset(assetId, user);
        access.own(asset.get("projectId").toString(), user);
        access.requireActiveProject(asset.get("projectId").toString());
        if (queries.activeTask(assetId)) throw Values.conflict("仍有运行中的任务，不能删除");
        if (archiveMapper.countAssetArchives(assetId) > 0) throw Values.conflict("已归档资产不能删除");
        assetMapper.markAssetDeleted(now(), assetId);
        access.audit(user, "ASSET_DELETED", assetId);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public TaskReference analyze(String assetId, String user) {
        var asset = queries.lockAsset(assetId, user);
        access.edit(asset.get("projectId").toString(), user);
        if (queries.activeTask(assetId)) throw Values.conflict("资产仍有运行中的任务");
        String input = asset.get("currentVersionId").toString();
        assetMapper.markAnalyzing(now(), assetId);
        String task =
                queueService.queue(
                        "ANALYZE_MODEL",
                        user,
                        asset.get("projectId").toString(),
                        assetId,
                        input,
                        null,
                        queries.inputPayload(input));
        return new TaskReference(task, TaskStatus.QUEUED.name());
    }

    private static String id() {
        return UUID.randomUUID().toString();
    }

    private static Timestamp now() {
        return Timestamp.from(Instant.now());
    }

    private static void validateUnits(String units, String axis) {
        if (!Set.of("mm", "cm", "m").contains(units) || !Set.of("Y", "Z").contains(axis))
            throw Values.bad("单位或坐标系不合法");
    }
}
