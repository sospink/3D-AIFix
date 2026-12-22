package com.reform.platform.modules.asset.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.reform.platform.modules.asset.entity.AssetVersionEntity;
import java.sql.Timestamp;
import java.util.List;
import java.util.Map;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

/**
 * Named persistence operations for asset_versions, including explicit lock and compare-and-set
 * semantics.
 */
@Mapper
public interface AssetVersionMapper extends BaseMapper<AssetVersionEntity> {
    /** Uses the entity mapping for ordinary record creation. */
    default int insertSourceVersion(
            @Param("id") String id,
            @Param("assetId") String assetId,
            @Param("sourceUnits") String sourceUnits,
            @Param("sourceUpAxis") String sourceUpAxis,
            @Param("createdAt") Timestamp createdAt) {
        AssetVersionEntity entity = new AssetVersionEntity();
        entity.setId(id);
        entity.setAssetId(assetId);
        entity.setKind("SOURCE");
        entity.setStatus("ANALYZING");
        entity.setSourceUnits(sourceUnits);
        entity.setSourceUpAxis(sourceUpAxis);
        entity.setCreatedAt(createdAt);
        return insert(entity);
    }

    /** Uses the entity mapping for ordinary record creation. */
    default int insertSourceVersionForUpload(
            @Param("id") String id,
            @Param("assetId") String assetId,
            @Param("sourceUnits") String sourceUnits,
            @Param("sourceUpAxis") String sourceUpAxis,
            @Param("createdAt") Timestamp createdAt) {
        AssetVersionEntity entity = new AssetVersionEntity();
        entity.setId(id);
        entity.setAssetId(assetId);
        entity.setKind("SOURCE");
        entity.setStatus("ANALYZING");
        entity.setSourceUnits(sourceUnits);
        entity.setSourceUpAxis(sourceUpAxis);
        entity.setCreatedAt(createdAt);
        return insert(entity);
    }

    List<Map<String, Object>> findAssetVersions(@Param("assetId") String assetId);

    /** Uses the entity mapping for ordinary record creation. */
    default int insertReadyVersion(
            @Param("id") String id,
            @Param("assetId") String assetId,
            @Param("kind") String kind,
            @Param("sourceVersionId") String sourceVersionId,
            @Param("taskId") String taskId,
            @Param("analysisJson") String analysisJson,
            @Param("qualityJson") String qualityJson,
            @Param("createdAt") Timestamp createdAt) {
        AssetVersionEntity entity = new AssetVersionEntity();
        entity.setId(id);
        entity.setAssetId(assetId);
        entity.setKind(kind);
        entity.setSourceVersionId(sourceVersionId);
        entity.setTaskId(taskId);
        entity.setStatus("READY");
        entity.setSourceUnits("mm");
        entity.setSourceUpAxis("Y");
        entity.setAnalysisJson(analysisJson);
        entity.setQualityJson(qualityJson);
        entity.setCreatedAt(createdAt);
        return insert(entity);
    }

    int markInputReady(@Param("id") String id);

    int failUnanalyzedVersion(@Param("status") String status, @Param("id") String id);

    int setVersionDecision(@Param("status") String status, @Param("id") String id);

    List<Map<String, Object>> findVersion(@Param("id") String id);
}
