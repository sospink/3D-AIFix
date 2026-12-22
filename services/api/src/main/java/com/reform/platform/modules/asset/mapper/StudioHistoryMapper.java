package com.reform.platform.modules.asset.mapper;

import java.util.List;
import java.util.Map;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface StudioHistoryMapper {
    List<Map<String, Object>> fileVersions(
            @Param("asset") String asset, @Param("limit") int limit, @Param("offset") long offset);

    long versionCount(@Param("asset") String asset, @Param("candidates") boolean candidates);

    List<Map<String, Object>> versions(
            @Param("asset") String asset,
            @Param("candidates") boolean candidates,
            @Param("limit") int limit,
            @Param("offset") long offset);

    long taskCount(@Param("asset") String asset, @Param("exclude") String exclude);

    List<Map<String, Object>> tasks(
            @Param("asset") String asset,
            @Param("exclude") String exclude,
            @Param("limit") int limit,
            @Param("offset") long offset);

    List<Map<String, Object>> anchors(
            @Param("asset") String asset,
            @Param("selected") String selected,
            @Param("task") String task);

    List<Map<String, Object>> presetSources(
            @Param("asset") String asset,
            @Param("ids") List<String> ids,
            @Param("digest") String digest);

    List<Map<String, Object>> currentTasks(
            @Param("asset") String asset, @Param("versions") List<String> versions);

    List<Map<String, Object>> currentPlans(
            @Param("asset") String asset,
            @Param("tasks") List<String> tasks,
            @Param("versions") List<String> versions);

    List<Map<String, Object>> decisions(
            @Param("asset") String asset, @Param("versions") List<String> versions);
}
