package com.reform.platform.modules.task.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.reform.platform.modules.task.entity.TaskRunEntity;
import java.sql.Timestamp;
import java.util.List;
import java.util.Map;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

/**
 * Named persistence operations for task_runs, including explicit lock and compare-and-set
 * semantics.
 */
@Mapper
public interface TaskRunMapper extends BaseMapper<TaskRunEntity> {
    List<String> projectConsolePlanTasks(@Param("projectId") String projectId);

    List<Map<String, Object>> findAssetTasks(@Param("assetId") String assetId);

    List<Map<String, Object>> findTaskStatus(@Param("id") String id);

    int updateRepairProgress(
            @Param("id") String id,
            @Param("token") String token,
            @Param("stage") String stage,
            @Param("repaired") int repaired,
            @Param("total") int total,
            @Param("now") Timestamp now);

    List<Map<String, Object>> findRepairTaskIds(@Param("planId") String planId);

    List<Map<String, Object>> findRepairTasks(@Param("planId") String planId);

    List<Map<String, Object>> lockActiveLease(
            @Param("id") String id,
            @Param("leaseToken") String leaseToken,
            @Param("leaseUntil") Timestamp leaseUntil);

    List<Map<String, Object>> findExecutionTask(@Param("id") String id);

    List<Map<String, Object>> findPlanningTask(@Param("id") String id);

    Integer countActiveAssetTasks(@Param("assetId") String assetId);

    /** Uses the entity mapping for ordinary record creation. */
    default int insertExecutionTask(
            @Param("id") String id,
            @Param("ownerUsername") String ownerUsername,
            @Param("taskType") String taskType,
            @Param("payload") String payload,
            @Param("projectId") String projectId,
            @Param("assetId") String assetId,
            @Param("inputVersionId") String inputVersionId,
            @Param("planId") String planId,
            @Param("createdAt") Timestamp createdAt,
            @Param("updatedAt") Timestamp updatedAt) {
        TaskRunEntity entity = new TaskRunEntity();
        entity.setId(id);
        entity.setOwnerUsername(ownerUsername);
        entity.setTaskType(taskType);
        entity.setPayload(payload);
        entity.setStatus("QUEUED");
        entity.setMaxAttempts(1);
        entity.setProjectId(projectId);
        entity.setAssetId(assetId);
        entity.setInputVersionId(inputVersionId);
        entity.setPlanId(planId);
        entity.setCreatedAt(createdAt);
        entity.setUpdatedAt(updatedAt);
        return insert(entity);
    }

    Long countVisibleTasks(
            @Param("user") String user,
            @Param("admin") boolean admin,
            @Param("project") String project,
            @Param("status") String status,
            @Param("search") String search);

    List<Map<String, Object>> findVisibleTasks(
            @Param("user") String user,
            @Param("admin") boolean admin,
            @Param("project") String project,
            @Param("status") String status,
            @Param("search") String search,
            @Param("limit") Integer limit,
            @Param("offset") Integer offset);

    List<Map<String, Object>> findQueuedType(@Param("capabilities") List<String> capabilities);

    /** Uses the entity mapping for ordinary record creation. */
    default int insertProbeOrPlan(
            @Param("id") String id,
            @Param("ownerUsername") String ownerUsername,
            @Param("taskType") String taskType,
            @Param("payload") String payload,
            @Param("maxAttempts") Integer maxAttempts,
            @Param("projectId") String projectId,
            @Param("createdAt") Timestamp createdAt,
            @Param("updatedAt") Timestamp updatedAt) {
        TaskRunEntity entity = new TaskRunEntity();
        entity.setId(id);
        entity.setOwnerUsername(ownerUsername);
        entity.setTaskType(taskType);
        entity.setPayload(payload);
        entity.setStatus("QUEUED");
        entity.setMaxAttempts(maxAttempts);
        entity.setProjectId(projectId);
        entity.setCreatedAt(createdAt);
        entity.setUpdatedAt(updatedAt);
        return insert(entity);
    }

    List<Map<String, Object>> findTaskView(@Param("id") String id);

    List<Map<String, Object>> lockQueuedTask(@Param("taskType") String taskType);

    int claimTask(
            @Param("workerId") String workerId,
            @Param("leaseToken") String leaseToken,
            @Param("leaseUntil") Timestamp leaseUntil,
            @Param("attempt") Integer attempt,
            @Param("updatedAt") Timestamp updatedAt,
            @Param("id") String id);

    int renewTaskLease(
            @Param("leaseUntil") Timestamp leaseUntil,
            @Param("updatedAt") Timestamp updatedAt,
            @Param("id") String id,
            @Param("leaseToken") String leaseToken,
            @Param("taskType") String taskType,
            @Param("leaseUntilAfter") Timestamp leaseUntilAfter);

    List<Map<String, Object>> findTaskType(@Param("id") String id);

    int completeTask(
            @Param("resultJson") String resultJson,
            @Param("updatedAt") Timestamp updatedAt,
            @Param("id") String id,
            @Param("leaseToken") String leaseToken,
            @Param("taskType") String taskType,
            @Param("leaseUntil") Timestamp leaseUntil);

    int failTask(
            @Param("errorCode") String errorCode,
            @Param("updatedAt") Timestamp updatedAt,
            @Param("id") String id,
            @Param("leaseToken") String leaseToken,
            @Param("taskType") String taskType,
            @Param("leaseUntil") Timestamp leaseUntil);

    List<Map<String, Object>> findTask(@Param("id") String id);

    List<Map<String, Object>> lockTask(@Param("id") String id);

    int requestCancellation(@Param("updatedAt") Timestamp updatedAt, @Param("id") String id);

    List<Map<String, Object>> lockExpiredTasks(@Param("leaseUntil") Timestamp leaseUntil);

    int recordLeaseExpired(@Param("id") String id);

    int recoverExpiredTasks(
            @Param("updatedAt") Timestamp updatedAt, @Param("leaseUntil") Timestamp leaseUntil);
}
