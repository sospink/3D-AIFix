package com.reform.platform.modules.asset.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.reform.platform.modules.asset.entity.AssetFileEntity;
import java.sql.Timestamp;
import java.util.List;
import java.util.Map;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

/**
 * Named persistence operations for asset_files, including explicit lock and compare-and-set
 * semantics.
 */
@Mapper
public interface AssetFileMapper extends BaseMapper<AssetFileEntity> {
    List<Map<String, Object>> findPublishedVersionFiles(@Param("versionId") String versionId);

    List<Map<String, Object>> findPublishedFile(@Param("id") String id);

    List<Map<String, Object>> findInputFile(
            @Param("id") String id, @Param("versionId") String versionId);

    Integer countLeaseArtifacts(
            @Param("taskId") String taskId,
            @Param("leaseToken") String leaseToken,
            @Param("fileRole") String fileRole);

    Integer countOwnedArtifacts(
            @Param("id") String id,
            @Param("taskId") String taskId,
            @Param("leaseToken") String leaseToken,
            @Param("fileRole") String fileRole);

    int publishLeaseFiles(
            @Param("versionId") String versionId,
            @Param("taskId") String taskId,
            @Param("leaseToken") String leaseToken);

    List<Map<String, Object>> findInputFiles(@Param("versionId") String versionId);

    /** Uses the entity mapping for ordinary record creation. */
    default int insertAssetFile(
            @Param("id") String id,
            @Param("assetId") String assetId,
            @Param("versionId") String versionId,
            @Param("taskId") String taskId,
            @Param("leaseToken") String leaseToken,
            @Param("fileRole") String fileRole,
            @Param("originalName") String originalName,
            @Param("formatName") String formatName,
            @Param("byteSize") Long byteSize,
            @Param("sha256") String sha256,
            @Param("objectKey") String objectKey,
            @Param("published") Boolean published,
            @Param("createdAt") Timestamp createdAt) {
        AssetFileEntity entity = new AssetFileEntity();
        entity.setId(id);
        entity.setAssetId(assetId);
        entity.setVersionId(versionId);
        entity.setTaskId(taskId);
        entity.setLeaseToken(leaseToken);
        entity.setFileRole(fileRole);
        entity.setOriginalName(originalName);
        entity.setFormatName(formatName);
        entity.setByteSize(byteSize);
        entity.setSha256(sha256);
        entity.setObjectKey(objectKey);
        entity.setPublished(published);
        entity.setCreatedAt(createdAt);
        return insert(entity);
    }
}
