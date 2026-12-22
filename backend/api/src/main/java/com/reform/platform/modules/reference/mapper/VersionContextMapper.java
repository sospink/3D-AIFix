package com.reform.platform.modules.reference.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.reform.platform.modules.reference.entity.VersionContextEntity;
import java.sql.Timestamp;
import java.util.List;
import java.util.Map;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface VersionContextMapper extends BaseMapper<VersionContextEntity> {
    List<Map<String, Object>> contextMetadata(@Param("version") String version);

    List<Map<String, Object>> snapshotRows(@Param("version") String version);

    List<Map<String, Object>> contextRevision(
            @Param("version") String version, @Param("lock") boolean lock);

    List<Map<String, Object>> locateAsset(@Param("asset") String asset);

    List<Map<String, Object>> assetBinding(
            @Param("asset") String asset, @Param("lock") boolean lock);

    List<Map<String, Object>> versionBinding(
            @Param("version") String version, @Param("asset") String asset);

    int updateReference(
            @Param("title") String title,
            @Param("description") String description,
            @Param("dimensions") String dimensions,
            @Param("user") String user,
            @Param("now") Timestamp now,
            @Param("id") String id);

    int removeReference(
            @Param("user") String user, @Param("now") Timestamp now, @Param("id") String id);

    int advanceRevision(
            @Param("user") String user,
            @Param("now") Timestamp now,
            @Param("version") String version,
            @Param("expected") int expected);

    int invalidateDrafts(@Param("asset") String asset, @Param("version") String version);

    int countReferences(@Param("version") String version);

    List<Map<String, Object>> findReference(
            @Param("id") String id,
            @Param("asset") String asset,
            @Param("version") String version,
            @Param("includeDeleted") boolean includeDeleted);
}
