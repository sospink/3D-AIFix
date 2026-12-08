package com.reform.platform.modules.repair.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.reform.platform.modules.repair.entity.RepairSuggestion;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface RepairSuggestionMapper extends BaseMapper<RepairSuggestion> {
    RepairSuggestion findCurrent(@Param("version") String version, @Param("revision") int revision);
}
