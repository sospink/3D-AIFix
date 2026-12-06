package com.reform.platform.modules.vision.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.reform.platform.modules.vision.entity.VisionRequestEntity;
import java.sql.Timestamp;
import java.util.List;
import java.util.Map;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface ReferenceVisionMapper extends BaseMapper<VisionRequestEntity> {
    List<Map<String, Object>> lockIdempotent(
            @Param("project") String project, @Param("user") String user, @Param("key") String key);

    int countActiveTasks(@Param("asset") String asset);

    int countReferences(@Param("version") String version);

    int enqueueTask(
            @Param("id") String id,
            @Param("user") String user,
            @Param("type") String type,
            @Param("payload") String payload,
            @Param("project") String project,
            @Param("asset") String asset,
            @Param("version") String version,
            @Param("now") Timestamp now);

    long countMatching(
            @Param("asset") String asset,
            @Param("version") String version,
            @Param("reference") String reference);

    List<Map<String, Object>> findMatching(
            @Param("asset") String asset,
            @Param("version") String version,
            @Param("reference") String reference,
            @Param("limit") int limit,
            @Param("offset") int offset);

    Map<String, Object> imageSource(@Param("reference") String reference);

    int saveNormalization(
            @Param("json") String json, @Param("now") Timestamp now, @Param("id") String id);

    int publishResult(
            @Param("json") String json, @Param("now") Timestamp now, @Param("task") String task);

    int changeState(
            @Param("status") String status,
            @Param("error") String error,
            @Param("now") Timestamp now,
            @Param("task") String task);

    List<Map<String, Object>> findRequest(@Param("id") String id, @Param("lock") boolean lock);

    Map<String, Object> taskState(@Param("task") String task);

    String findAppliedNote(
            @Param("asset") String asset,
            @Param("version") String version,
            @Param("description") String description,
            @Param("user") String user);

    int saveApplication(
            @Param("reference") String reference,
            @Param("description") String description,
            @Param("user") String user,
            @Param("now") Timestamp now,
            @Param("revision") int revision,
            @Param("id") String id);

    int countApplications(@Param("reference") String reference);

    List<Map<String, Object>> locateAsset(@Param("asset") String asset);

    List<Map<String, Object>> assetBinding(
            @Param("asset") String asset, @Param("lock") boolean lock);

    List<Map<String, Object>> versionBinding(
            @Param("version") String version, @Param("asset") String asset);

    List<Map<String, Object>> imageBinding(
            @Param("reference") String reference,
            @Param("asset") String asset,
            @Param("version") String version,
            @Param("includeDeleted") boolean includeDeleted);

    List<Map<String, Object>> findByTask(@Param("task") String task);
}
