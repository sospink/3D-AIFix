package com.reform.platform.modules.repair.mapper;

import com.reform.platform.modules.repair.entity.RepairFeedbackAction;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface RepairFeedbackMapper {
    List<RepairFeedbackAction> findRequest(
            @Param("assetId") String assetId, @Param("requestId") String requestId);

    List<RepairFeedbackAction> findParent(@Param("parentTaskId") String parentTaskId);

    List<RepairFeedbackAction> findPlan(@Param("planId") String planId);

    int insert(RepairFeedbackAction action);
}
