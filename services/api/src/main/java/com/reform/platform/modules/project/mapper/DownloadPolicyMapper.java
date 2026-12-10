package com.reform.platform.modules.project.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.reform.platform.modules.project.entity.DownloadPolicyEntity;
import java.sql.Timestamp;
import java.util.List;
import java.util.Map;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface DownloadPolicyMapper extends BaseMapper<DownloadPolicyEntity> {
    List<Map<String, Object>> currentPolicy(
            @Param("user") String user, @Param("project") String project);

    List<Map<String, Object>> visiblePoliciesForUser(@Param("user") String user);

    List<Map<String, Object>> lockRevision(@Param("project") String project);

    int replacePolicy(
            @Param("revision") int revision,
            @Param("rules") String rules,
            @Param("user") String user,
            @Param("now") Timestamp now,
            @Param("project") String project);

    List<Map<String, Object>> fileCategory(@Param("id") String id);

    List<Map<String, Object>> referenceCategory(
            @Param("id") String id, @Param("asset") String asset, @Param("version") String version);
}
