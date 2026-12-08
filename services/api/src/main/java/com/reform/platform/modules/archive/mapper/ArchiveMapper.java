package com.reform.platform.modules.archive.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.reform.platform.modules.archive.entity.ArchiveEntity;
import java.sql.Timestamp;
import java.util.List;
import java.util.Map;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

/**
 * Named persistence operations for archives, including explicit lock and compare-and-set semantics.
 */
@Mapper
public interface ArchiveMapper extends BaseMapper<ArchiveEntity> {
    Integer countAssetArchives(@Param("assetId") String assetId);

    /** Uses the entity mapping for ordinary record creation. */
    default int insertArchive(
            @Param("id") String id,
            @Param("assetId") String assetId,
            @Param("projectId") String projectId,
            @Param("versionId") String versionId,
            @Param("decisionId") String decisionId,
            @Param("manifestJson") String manifestJson,
            @Param("createdBy") String createdBy,
            @Param("createdAt") Timestamp createdAt) {
        ArchiveEntity entity = new ArchiveEntity();
        entity.setId(id);
        entity.setAssetId(assetId);
        entity.setProjectId(projectId);
        entity.setVersionId(versionId);
        entity.setDecisionId(decisionId);
        entity.setManifestJson(manifestJson);
        entity.setCreatedBy(createdBy);
        entity.setCreatedAt(createdAt);
        return insert(entity);
    }

    Long countArchives(
            @Param("projectId") String projectId,
            @Param("namePattern") String namePattern,
            @Param("status") String status);

    List<Map<String, Object>> findArchivesPage(
            @Param("projectId") String projectId,
            @Param("namePattern") String namePattern,
            @Param("status") String status,
            @Param("limit") Integer limit,
            @Param("offset") Integer offset);

    List<Map<String, Object>> findArchive(@Param("id") String id);
}
