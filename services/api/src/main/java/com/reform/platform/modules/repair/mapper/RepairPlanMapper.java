package com.reform.platform.modules.repair.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.reform.platform.modules.repair.entity.RepairPlanEntity;
import java.sql.Timestamp;
import java.util.List;
import java.util.Map;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

/**
 * Named persistence operations for repair_plans, including explicit lock and compare-and-set
 * semantics.
 */
@Mapper
public interface RepairPlanMapper extends BaseMapper<RepairPlanEntity> {
    int invalidateAssetPlans(@Param("assetId") String assetId);

    List<Map<String, Object>> findAssetPlans(@Param("assetId") String assetId);

    /** Uses the entity mapping for ordinary record creation. */
    default int insertRepairPlan(
            @Param("id") String id,
            @Param("assetId") String assetId,
            @Param("inputVersionId") String inputVersionId,
            @Param("taskId") String taskId,
            @Param("goal") String goal,
            @Param("createdBy") String createdBy,
            @Param("createdAt") Timestamp createdAt,
            @Param("contextRevision") Integer contextRevision,
            @Param("selectionContextJson") String selectionContextJson,
            @Param("referencesSnapshotJson") String referencesSnapshotJson,
            @Param("templateSnapshotJson") String templateSnapshotJson) {
        RepairPlanEntity entity = new RepairPlanEntity();
        entity.setId(id);
        entity.setAssetId(assetId);
        entity.setInputVersionId(inputVersionId);
        entity.setTaskId(taskId);
        entity.setGoal(goal);
        entity.setStatus("GENERATING");
        entity.setCreatedBy(createdBy);
        entity.setCreatedAt(createdAt);
        entity.setContextRevision(contextRevision);
        entity.setSelectionContextJson(selectionContextJson);
        entity.setReferencesSnapshotJson(referencesSnapshotJson);
        entity.setTemplateSnapshotJson(templateSnapshotJson);
        return insert(entity);
    }

    List<Map<String, Object>> findPlan(@Param("id") String id);

    List<Map<String, Object>> findPlanAsset(@Param("id") String id);

    List<Map<String, Object>> lockPlan(@Param("id") String id);

    int approvePlan(
            @Param("approvedParametersJson") String approvedParametersJson,
            @Param("approvedBy") String approvedBy,
            @Param("approvedAt") Timestamp approvedAt,
            @Param("id") String id);

    List<Map<String, Object>> lockPlanForPublication(@Param("id") String id);

    int publishPlanDraft(
            @Param("draftJson") String draftJson,
            @Param("status") String status,
            @Param("id") String id);

    int invalidateOldInputPlans(
            @Param("assetId") String assetId, @Param("inputVersionId") String inputVersionId);

    int failGeneratingPlan(@Param("status") String status, @Param("id") String id);
}
