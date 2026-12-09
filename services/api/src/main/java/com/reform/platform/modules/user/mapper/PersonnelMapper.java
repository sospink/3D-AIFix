package com.reform.platform.modules.user.mapper;

import com.reform.platform.modules.user.entity.UserAccount;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface PersonnelMapper {
    record GrantRow(String username, String projectId, String projectName, String role) {}

    record GrantSummary(
            String username, String projectId, String projectName, String role, long total) {}

    record GrantOption(String projectId, String projectName, String role) {}

    List<GrantSummary> grantSummaries(
            @Param("usernames") List<String> usernames, @Param("project") String project);

    List<GrantOption> grantOptions(
            @Param("username") String username,
            @Param("q") String q,
            @Param("assigned") boolean assigned,
            @Param("offset") int offset,
            @Param("limit") int limit);

    long grantOptionCount(
            @Param("username") String username,
            @Param("q") String q,
            @Param("assigned") boolean assigned);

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
