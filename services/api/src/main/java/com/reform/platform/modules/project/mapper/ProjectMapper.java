package com.reform.platform.modules.project.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.reform.platform.modules.project.entity.ProjectMember;
import com.reform.platform.modules.project.entity.ProjectRecord;
import com.reform.platform.modules.project.vo.MemberView;
import java.sql.Timestamp;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface ProjectMapper extends BaseMapper<ProjectRecord> {
    List<ProjectRecord> searchPage(
            @Param("admin") boolean admin,
            @Param("username") String username,
            @Param("search") String search,
            @Param("status") String status,
            @Param("limit") int limit,
            @Param("offset") int offset);

    long countVisible(
            @Param("admin") boolean admin,
            @Param("username") String username,
            @Param("search") String search,
            @Param("status") String status);

    List<ProjectRecord> searchVisible(
            @Param("admin") boolean admin,
            @Param("username") String username,
            @Param("search") String search,
            @Param("status") String status);

    ProjectRecord lockVisible(@Param("id") String id);

    String memberRole(@Param("id") String id, @Param("username") String username);

    List<MemberView> members(@Param("id") String id);

    int changeMember(
            @Param("id") String id, @Param("username") String username, @Param("role") String role);

    int addMember(ProjectMember member);

    int removeMember(@Param("id") String id, @Param("username") String username);

    long countOwnedProject(@Param("id") String id, @Param("owner") String owner);

    long activeTaskCount(@Param("id") String id);

    List<String> legacyActivePayloads();

    long activeUploadCount(@Param("id") String id, @Param("now") Timestamp now);

    long assetCount(@Param("id") String id);

    long templateCount(@Param("id") String id);

    long templateHistoryCount(@Param("id") String id);

    int updateDetails(
            @Param("id") String id,
            @Param("name") String name,
            @Param("description") String description);

    int archive(
            @Param("id") String id,
            @Param("actor") String actor,
            @Param("at") Timestamp at,
            @Param("reason") String reason);

    int restore(@Param("id") String id);
}
