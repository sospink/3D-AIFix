package com.reform.platform.modules.workspace.mapper;

import com.reform.platform.modules.workspace.vo.ProjectOverviewView;
import java.sql.Timestamp;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface WorkspaceOverviewMapper {
    ProjectOverviewView.Metrics metrics(
            @Param("projectId") String projectId,
            @Param("start") Timestamp start,
            @Param("end") Timestamp end);

    List<OverviewRows.Trend> importTrend(
            @Param("projectId") String projectId,
            @Param("start") Timestamp start,
            @Param("end") Timestamp end,
            @Param("mysql") boolean mysql);

    List<OverviewRows.Trend> archiveTrend(
            @Param("projectId") String projectId,
            @Param("start") Timestamp start,
            @Param("end") Timestamp end,
            @Param("mysql") boolean mysql);

    List<OverviewRows.Stage> stages(@Param("projectId") String projectId);

    List<OverviewRows.Asset> priorityAssets(@Param("projectId") String projectId);

    List<OverviewRows.Activity> recentActivity(
            @Param("projectId") String projectId,
            @Param("start") Timestamp start,
            @Param("end") Timestamp end,
            @Param("mysql") boolean mysql);
}
