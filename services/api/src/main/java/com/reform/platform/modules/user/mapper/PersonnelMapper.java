package com.reform.platform.modules.user.mapper;

import com.reform.platform.modules.user.entity.UserAccount;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface PersonnelMapper {
    record GrantRow(String username, String projectId, String projectName, String role) {}

    List<UserAccount> search(
            @Param("search") String search,
            @Param("project") String project,
            @Param("role") String role,
            @Param("enabled") Boolean enabled,
            @Param("offset") int offset,
            @Param("size") int size);

    long count(
            @Param("search") String search,
            @Param("project") String project,
            @Param("role") String role,
            @Param("enabled") Boolean enabled);

    List<GrantRow> grants(
            @Param("usernames") List<String> usernames, @Param("project") String project);
}
