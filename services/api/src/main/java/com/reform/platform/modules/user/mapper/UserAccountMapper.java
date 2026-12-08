package com.reform.platform.modules.user.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.reform.platform.modules.user.entity.UserAccount;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface UserAccountMapper extends BaseMapper<UserAccount> {
    UserAccount findVisible(@Param("username") String username, @Param("mysql") boolean mysql);

    List<UserAccount> search(
            @Param("search") String search,
            @Param("enabled") Boolean enabled,
            @Param("role") String role,
            @Param("size") int size,
            @Param("offset") int offset,
            @Param("mysql") boolean mysql);

    long countSearch(
            @Param("search") String search,
            @Param("enabled") Boolean enabled,
            @Param("role") String role);

    List<String> lockAdministrators();

    String lockEnabledUser(@Param("username") String username);

    String lockVisibleUser(@Param("username") String username);

    String lockPassword(@Param("username") String username);

    long countOwnedProjects(@Param("username") String username);

    int deleteMemberships(@Param("username") String username);

    int deleteSessions(@Param("username") String username);
}
