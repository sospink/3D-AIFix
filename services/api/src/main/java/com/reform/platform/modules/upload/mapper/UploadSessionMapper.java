package com.reform.platform.modules.upload.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.reform.platform.modules.upload.entity.UploadChunkEntity;
import com.reform.platform.modules.upload.entity.UploadSessionEntity;
import java.sql.Timestamp;
import java.util.List;
import java.util.Map;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface UploadSessionMapper extends BaseMapper<UploadSessionEntity> {
    List<Map<String, Object>> lockIdempotent(
            @Param("project") String project, @Param("user") String user, @Param("key") String key);

    List<Map<String, Object>> lockOwner(@Param("user") String user);

    int countOpen(@Param("user") String user, @Param("now") Timestamp now);

    long countMatching(
            @Param("project") String project,
            @Param("user") String user,
            @Param("status") String status,
            @Param("now") Timestamp now);

    List<Map<String, Object>> findMatching(
            @Param("project") String project,
            @Param("user") String user,
            @Param("status") String status,
            @Param("now") Timestamp now,
            @Param("limit") int limit,
            @Param("offset") int offset);

    List<Map<String, Object>> findSession(@Param("id") String id, @Param("lock") boolean lock);

    List<Map<String, Object>> findChunk(@Param("id") String id, @Param("index") int index);

    List<Map<String, Object>> findChunks(@Param("id") String id);

    int countIntent(@Param("key") String key, @Param("id") String id);

    int insertIntent(@Param("key") String key, @Param("id") String id, @Param("now") Timestamp now);

    int insertChunk(UploadChunkEntity chunk);

    int markChunkSaved(@Param("now") Timestamp now, @Param("id") String id);

    int markCompleted(
            @Param("asset") String asset,
            @Param("task") String task,
            @Param("now") Timestamp now,
            @Param("id") String id);

    int changeStatus(
            @Param("status") String status, @Param("now") Timestamp now, @Param("id") String id);

    List<String> findCleanupSessions(
            @Param("now") Timestamp now, @Param("cutoff") Timestamp cutoff);

    List<Map<String, Object>> locateProject(@Param("id") String id);

    List<Map<String, Object>> lockProjectIncludingDeleted(@Param("project") String project);

    List<String> findIntentKeys(@Param("id") String id);

    int deleteIntent(@Param("key") String key);

    int markCleaned(@Param("id") String id);

    List<String> abandonedIntentKeys(
            @Param("id") String id, @Param("key") String key, @Param("cutoff") Timestamp cutoff);
}
