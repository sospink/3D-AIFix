package com.reform.platform.modules.asset.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.reform.platform.modules.asset.entity.AssetEntity;
import java.sql.Timestamp;
import java.util.List;
import java.util.Map;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

/**
 * Named persistence operations for assets, including explicit lock and compare-and-set semantics.
 */
@Mapper
public interface AssetMapper extends BaseMapper<AssetEntity> {
    List<com.reform.platform.modules.asset.vo.AssemblyOptions.Fragment> matchingFragments(
            @Param("projectId") String projectId, @Param("sha256") String sha256);

    List<Map<String, Object>> findVisibleAsset(@Param("id") String id);

    Long countAssets(
            @Param("projectId") String projectId, @Param("namePattern") String namePattern);

    List<Map<String, Object>> findAssetsPage(
            @Param("projectId") String projectId,
            @Param("namePattern") String namePattern,
            @Param("limit") Integer limit,
            @Param("offset") Integer offset);

    int updateCurrentSource(
            @Param("currentVersionId") String currentVersionId,
            @Param("units") String units,
            @Param("upAxis") String upAxis,
            @Param("updatedAt") Timestamp updatedAt,
            @Param("id") String id);

    int renameAsset(
            @Param("name") String name,
            @Param("updatedAt") Timestamp updatedAt,
            @Param("id") String id);

    int markAssetDeleted(@Param("updatedAt") Timestamp updatedAt, @Param("id") String id);

    int markAnalyzing(@Param("updatedAt") Timestamp updatedAt, @Param("id") String id);

    int markRepairing(@Param("updatedAt") Timestamp updatedAt, @Param("id") String id);

    List<Map<String, Object>> lockAssetIdentity(@Param("id") String id);

    List<Map<String, Object>> lockCurrentAsset(@Param("id") String id);

    int adoptCanonicalVersion(
            @Param("currentVersionId") String currentVersionId,
            @Param("updatedAt") Timestamp updatedAt,
            @Param("id") String id);

    int markAwaitingReview(@Param("updatedAt") Timestamp updatedAt, @Param("id") String id);

    int failCurrentAsset(
            @Param("status") String status,
            @Param("updatedAt") Timestamp updatedAt,
            @Param("id") String id,
            @Param("currentVersionId") String currentVersionId);

    int adoptCandidate(
            @Param("adoptedVersionId") String adoptedVersionId,
            @Param("updatedAt") Timestamp updatedAt,
            @Param("id") String id);

    int markReady(@Param("updatedAt") Timestamp updatedAt, @Param("id") String id);

    List<Map<String, Object>> findAssetProject(@Param("id") String id);

    List<Map<String, Object>> lockVisibleAsset(@Param("id") String id);

    Map<String, Object> findAssetRow(@Param("id") String id);
}
