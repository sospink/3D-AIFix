package com.reform.platform.modules.task.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.reform.platform.modules.task.entity.WorkerNodeEntity;
import java.sql.Timestamp;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

/**
 * Named persistence operations for worker_nodes, including explicit lock and compare-and-set
 * semantics.
 */
@Mapper
public interface WorkerNodeMapper extends BaseMapper<WorkerNodeEntity> {
    int touchTaskWorker(@Param("lastSeen") Timestamp lastSeen, @Param("id") String id);

    int updateWorker(
            @Param("capabilities") String capabilities,
            @Param("lastSeen") Timestamp lastSeen,
            @Param("workerId") String workerId);

    /** Uses the entity mapping for ordinary record creation. */
    default int insertWorker(
            @Param("workerId") String workerId,
            @Param("capabilities") String capabilities,
            @Param("lastSeen") Timestamp lastSeen) {
        WorkerNodeEntity entity = new WorkerNodeEntity();
        entity.setWorkerId(workerId);
        entity.setCapabilities(capabilities);
        entity.setLastSeen(lastSeen);
        return insert(entity);
    }

    int updateWorkerAfterConflict(
            @Param("capabilities") String capabilities,
            @Param("lastSeen") Timestamp lastSeen,
            @Param("workerId") String workerId);
}
