package com.reform.platform.modules.system.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.reform.platform.modules.system.entity.AuditEvent;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface AuditMapper extends BaseMapper<AuditEvent> {
    long countVisible(@Param("project") String project, @Param("search") String search);

    List<AuditEvent> searchVisible(
            @Param("project") String project,
            @Param("search") String search,
            @Param("size") int size,
            @Param("offset") int offset,
            @Param("mysql") boolean mysql);
}
