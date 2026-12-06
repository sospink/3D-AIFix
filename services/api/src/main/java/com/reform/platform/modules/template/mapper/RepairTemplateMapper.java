package com.reform.platform.modules.template.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.reform.platform.modules.template.entity.RepairTemplateEntity;
import com.reform.platform.modules.template.entity.RepairTemplateRevisionEntity;
import java.sql.Timestamp;
import java.util.List;
import java.util.Map;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface RepairTemplateMapper extends BaseMapper<RepairTemplateEntity> {
    long countMatching(
            @Param("project") String project,
            @Param("query") String query,
            @Param("enabled") Boolean enabled);

    List<Map<String, Object>> findMatching(
            @Param("project") String project,
            @Param("query") String query,
            @Param("enabled") Boolean enabled,
            @Param("limit") int limit,
            @Param("offset") int offset);

    long countRevisions(@Param("id") String id, @Param("project") String project);

    List<Map<String, Object>> findRevisions(
            @Param("id") String id,
            @Param("project") String project,
            @Param("limit") int limit,
            @Param("offset") int offset);

    List<Map<String, Object>> findRecipe(
            @Param("project") String project,
            @Param("id") String id,
            @Param("includeDeleted") boolean includeDeleted,
            @Param("lock") boolean lock);

    List<Map<String, Object>> lockNames(@Param("project") String project, @Param("key") String key);

    int updateRecipe(
            @Param("name") String name,
            @Param("key") String key,
            @Param("description") String description,
            @Param("goal") String goal,
            @Param("constraints") String constraints,
            @Param("enabled") boolean enabled,
            @Param("user") String user,
            @Param("now") Timestamp now,
            @Param("id") String id,
            @Param("project") String project,
            @Param("revision") int revision);

    int softDelete(
            @Param("user") String user,
            @Param("now") Timestamp now,
            @Param("id") String id,
            @Param("project") String project,
            @Param("revision") int revision);

    int insertRevision(RepairTemplateRevisionEntity revision);
}
