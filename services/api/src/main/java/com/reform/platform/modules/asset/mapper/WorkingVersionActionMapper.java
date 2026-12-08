package com.reform.platform.modules.asset.mapper;

import com.reform.platform.modules.asset.entity.WorkingVersionAction;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface WorkingVersionActionMapper {
    List<WorkingVersionAction> find(
            @Param("assetId") String assetId, @Param("requestId") String requestId);

    int insert(WorkingVersionAction action);
}
