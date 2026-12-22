package com.reform.platform.modules.asset.service;

import com.reform.platform.common.Values;
import com.reform.platform.modules.auth.service.Access;
import com.reform.platform.modules.task.mapper.TaskRunMapper;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;

/** Creates one-attempt workflow jobs inside the caller business transaction. */
@Service
public class WorkflowQueueService {
    private final TaskRunMapper taskRunMapper;
    private final Access access;

    public WorkflowQueueService(TaskRunMapper taskRunMapper, Access access) {
        this.taskRunMapper = taskRunMapper;
        this.access = access;
    }

    public String queue(
            String type,
            String user,
            String project,
            String asset,
            String version,
            String plan,
            Map<String, Object> payload) {
        String encoded = Values.encode(payload);
        if (encoded.length() > 2 * 1024 * 1024) throw Values.bad("任务上下文超过2MiB");
        String id = id();
        taskRunMapper.insertExecutionTask(
                id, user, type, encoded, project, asset, version, plan, now(), now());
        access.audit(user, "TASK_CREATED", id);
        return id;
    }

    private static String id() {
        return UUID.randomUUID().toString();
    }

    private static Timestamp now() {
        return Timestamp.from(Instant.now());
    }
}
