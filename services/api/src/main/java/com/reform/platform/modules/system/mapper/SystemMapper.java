package com.reform.platform.modules.system.mapper;

import java.sql.Timestamp;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface SystemMapper {
    int probe();

    int activeWorkers(@Param("since") Timestamp since, @Param("capability") String capability);
}
