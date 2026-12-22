package com.reform.platform.modules.task.service;

import com.reform.platform.common.Values;
import com.reform.platform.config.IntegrationFiles;
import com.reform.platform.modules.auth.service.Access;
import com.reform.platform.modules.reference.service.VersionContextService;
import com.reform.platform.modules.repair.service.WorkflowService;
import com.reform.platform.modules.task.domain.TaskStatus;
import com.reform.platform.modules.task.domain.TaskType;
import com.reform.platform.modules.task.mapper.TaskRunMapper;
import com.reform.platform.modules.task.mapper.WorkerNodeMapper;
import com.reform.platform.modules.vision.service.ReferenceVisionService;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

@Service
public class TaskService {
    private final TaskRunMapper taskRunMapper;
    private final WorkerNodeMapper workerNodeMapper;
    private final WorkflowService flow;
    private final Access access;
    private final ReferenceVisionService vision;
    private final boolean presetMode;
    private static final Set<String> WORKER_TYPES = TaskType.workerTypes();
    private static final List<String> REPAIR_STAGES =
            List.of(
                    "READING",
                    "ANALYZING",
                    "PATCHING",
                    "CHECKING",
                    "EXPORTING",
                    "VERIFYING",
                    "PUBLISHING");
    private static final JsonMapper JSON = JsonMapper.builder().build();

    public TaskService(
            TaskRunMapper taskRunMapper,
            WorkerNodeMapper workerNodeMapper,
            WorkflowService flow,
            Access access,
            ReferenceVisionService vision,
            @Value("${aifix.preset-mode:false}") boolean presetMode) {
        this.taskRunMapper = taskRunMapper;
        this.workerNodeMapper = workerNodeMapper;
        this.flow = flow;
        this.access = access;
        this.vision = vision;
        this.presetMode = presetMode;
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public String create(String username, Map<String, Object> payload) {
        return insert(username, TaskType.SYSTEM_PROBE.name(), payload, 3);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public String createPlan(String username, Map<String, Object> payload) {
        if (presetMode) {
            payload = new LinkedHashMap<>(payload);
            payload.put("presetMode", true);
        }
        return insert(username, TaskType.AGENT_PLAN.name(), payload, 1);
    }

    private String insert(
            String username, String type, Map<String, Object> payload, int maxAttempts) {
        String projectId = null;
        if (payload.containsKey("projectId")) {
            if (!(payload.get("projectId") instanceof String project)
                    || project.isBlank()
                    || project.length() > 64) throw Values.bad("projectId不合法");
            projectId = project;
            access.edit(projectId, username);
        }
        String encoded = JSON.writeValueAsString(payload);
        if (encoded.length() > 16384)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "任务参数过大");
        String id = UUID.randomUUID().toString();
        taskRunMapper.insertProbeOrPlan(
                id, username, type, encoded, maxAttempts, projectId, now(), now());
        audit(username, "TASK_CREATED", id);
        return id;
    }

    public Map<String, Object> get(String id, String username) {
        var rows = taskRunMapper.findTaskView(id);
        if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "任务不存在或无访问权限");
        var row = rows.getFirst();
        authorize(row, username, false);
        vision.authorizeTaskResult(row, username);
        return jobRow(row, username);
    }

    public Map<String, Object> list(
            String user, String project, String status, String q, int page, int size) {
        Values.page(page);
        Values.size(size);
        if (project != null && !project.isBlank()) access.view(project, user);
        if (status != null && !status.isBlank() && !TaskStatus.supports(status))
            throw Values.bad("未知任务状态");
        project = project == null || project.isBlank() ? null : project;
        status = status == null || status.isBlank() ? null : status;
        boolean admin = access.admin(user);
        String search = Values.like(q);
        Long count = taskRunMapper.countVisibleTasks(user, admin, project, status, search);
        var rows =
                taskRunMapper.findVisibleTasks(
                        user, admin, project, status, search, size, (page - 1) * size);
        return Values.page(rows.stream().map(row -> jobRow(row, user)).toList(), count, page, size);
    }

    private Map<String, Object> jobRow(Map<String, Object> row, String user) {
        var result = new LinkedHashMap<>(row);
        result.putAll(Values.camel(row));
        result.put("type", row.get("task_type"));
        var payload = Values.object(row.get("payload"));
        result.remove("payload");
        result.put(
                "templateSnapshot",
                payload.get("templateSnapshot") instanceof Map<?, ?>
                        ? Values.object(payload.get("templateSnapshot"))
                        : null);
        if (!"SYSTEM_PROBE".equals(row.get("task_type"))
                && payload.get("assetVersionId") instanceof String
                && (payload.containsKey("selectionContext") || payload.containsKey("references")))
            result.put("contextSnapshot", VersionContextService.fromPayload(payload));
        result.put(
                "result",
                row.get("result_json") == null ? null : Values.object(row.get("result_json")));
        if (!vision.mayReadTaskResult(row, user)) {
            result.remove("result_json");
            result.remove("resultJson");
            result.put("result", null);
            result.put("resultRestricted", true);
        }
        return result;
    }

    private void authorize(Map<String, Object> row, String user, boolean write) {
        if (row.get("project_id") != null) {
            if (write) access.edit(row.get("project_id").toString(), user);
            else access.view(row.get("project_id").toString(), user);
        } else if (!row.get("owner_username").equals(user)) throw Values.missing();
    }

    @Transactional
    public Map<String, Object> claim(String workerId, List<String> capabilities) {
        var accepted = capabilities.stream().filter(WORKER_TYPES::contains).distinct().toList();
        if (accepted.isEmpty()) return null;
        var rows = taskRunMapper.findQueuedType(accepted);
        if (rows.isEmpty()) return null;
        return claimType(workerId, rows.getFirst().get("task_type").toString());
    }

    @Transactional
    public Map<String, Object> claimPlan(String runnerId) {
        return claimType(runnerId, "AGENT_PLAN");
    }

    @Transactional
    public Map<String, Object> claimHarness(String runnerId, List<String> capabilities) {
        var accepted =
                capabilities.stream()
                        .filter(
                                type ->
                                        type.equals("AGENT_PLAN")
                                                || (type.equals(ReferenceVisionService.TYPE)
                                                        && vision.available()))
                        .distinct()
                        .toList();
        if (accepted.isEmpty()) return null;
        var next = taskRunMapper.findQueuedType(accepted);
        return next.isEmpty()
                ? null
                : claimType(runnerId, next.getFirst().get("task_type").toString());
    }

    private Map<String, Object> claimType(String workerId, String type) {
        var rows = taskRunMapper.lockQueuedTask(type);
        if (rows.isEmpty()) return null;
        var row = rows.getFirst();
        String id = row.get("id").toString(), token = UUID.randomUUID().toString();
        int attempt = ((Number) row.get("attempt")).intValue() + 1;
        taskRunMapper.claimTask(
                workerId, token, Timestamp.from(Instant.now().plusSeconds(30)), attempt, now(), id);
        audit(workerId, "TASK_CLAIMED", id);
        if (type.equals(ReferenceVisionService.TYPE)) vision.state(id, "RUNNING", null);
        return Map.of(
                "id",
                id,
                "type",
                row.get("task_type"),
                "payload",
                VersionContextService.executionPayload(Values.object(row.get("payload"))),
                "leaseToken",
                token,
                "leaseSeconds",
                30,
                "attempt",
                attempt);
    }

    @Transactional
    public void heartbeat(String id, String token) {
        var row = flow.requireLease(id, token, WORKER_TYPES);
        heartbeatTyped(id, token, row.get("task_type").toString());
    }

    /** A progress snapshot cannot renew a lease, publish files or approve a result. */
    @Transactional
    public void recordRepairProgress(String id, String token, String stage, int repaired) {
        var row = flow.requireLease(id, token, Set.of("REPAIR_MODEL"));
        var payload = Values.object(row.get("payload"));
        var ids = Values.object(payload.get("parameters")).get("boundaryLoopIds");
        if (!"multi_boundary_patch_v1".equals(payload.get("strategy"))
                || !(ids instanceof List<?> targets)
                || targets.isEmpty()
                || targets.size() > 8) {
            throw Values.conflict("当前修复策略不支持逐孔进度");
        }
        int step = REPAIR_STAGES.indexOf(stage);
        int patching = REPAIR_STAGES.indexOf("PATCHING");
        if (step < 0
                || repaired < 0
                || repaired > targets.size()
                || (step < patching && repaired != 0)
                || (step > patching && repaired != targets.size())) {
            throw Values.bad("进度与已批准的修复范围不符");
        }
        if (row.get("repair_stage") instanceof String prior) {
            int count = ((Number) row.get("repaired_loops")).intValue();
            if (step < REPAIR_STAGES.indexOf(prior) || repaired < count)
                throw Values.conflict("修复进度不可回退");
            if (stage.equals(prior) && repaired == count) return;
        }
        requireLease(
                taskRunMapper.updateRepairProgress(
                        id, token, stage, repaired, targets.size(), now()));
    }

    public void heartbeatTyped(String id, String token, String type) {
        int count =
                taskRunMapper.renewTaskLease(
                        Timestamp.from(Instant.now().plusSeconds(30)),
                        now(),
                        id,
                        token,
                        type,
                        now());
        requireLease(count);
        workerNodeMapper.touchTaskWorker(now(), id);
    }

    public String harnessType(String id) {
        var rows = taskRunMapper.findTaskType(id);
        if (rows.isEmpty()
                || !Set.of("AGENT_PLAN", ReferenceVisionService.TYPE)
                        .contains(rows.getFirst().get("task_type")))
            throw Values.conflict("任务不是受支持的Harness类型");
        return rows.getFirst().get("task_type").toString();
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void heartbeatHarness(String id, String token) {
        String type = harnessType(id);
        if (type.equals(ReferenceVisionService.TYPE)) vision.activeLease(id, token);
        heartbeatTyped(id, token, type);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void completeHarness(String id, String token, Map<String, Object> result) {
        if (harnessType(id).equals("AGENT_PLAN")) {
            completePlan(id, token, result);
            return;
        }
        var task = vision.activeLease(id, token);
        var checked = vision.publish(task, result);
        completeResult(task, token, checked);
    }

    @Transactional
    public void complete(String id, String token, Map<String, Object> result) {
        var task = flow.requireLease(id, token, WORKER_TYPES);
        completeResult(task, token, result);
    }

    @Transactional
    public void completePlan(String id, String token, Map<String, Object> result) {
        var task = flow.requireLease(id, token, Set.of("AGENT_PLAN"));
        var payload = JSON.readValue(task.get("payload").toString(), Map.class);
        if (Boolean.TRUE.equals(payload.get("presetMode")) != presetMode
                || presetMode != IntegrationFiles.PRESET_MODEL.equals(result.get("model"))) {
            throw Values.conflict("当前规划模式与任务不一致，请重新规划");
        }
        com.reform.platform.modules.agent.service.PlanResultValidator.validate(
                result,
                payload.get("assetVersionId").toString(),
                payload.getOrDefault("evidenceSource", "USER_PROVIDED_SUMMARY").toString());
        completeResult(task, token, result);
    }

    private void completeResult(
            Map<String, Object> task, String token, Map<String, Object> supplied) {
        String id = task.get("id").toString(), type = task.get("task_type").toString();
        Map<String, Object> result = new LinkedHashMap<>(supplied);
        int max =
                type.equals("ANALYZE_MODEL")
                        ? 4 * 1024 * 1024
                        : type.equals("REPAIR_MODEL") ? 128 * 1024 : 32768;
        if (Values.encode(result).length() > max) throw Values.bad("任务结果超过允许大小");
        flow.publish(task, token, result);
        String encoded = JSON.writeValueAsString(result);
        int count = taskRunMapper.completeTask(encoded, now(), id, token, type, now());
        requireLease(count);
        audit(
                Set.of("AGENT_PLAN", ReferenceVisionService.TYPE).contains(type)
                        ? "harness"
                        : "worker",
                "TASK_COMPLETED",
                id);
    }

    @Transactional
    public void fail(String id, String token, String code) {
        var task = flow.requireLease(id, token, WORKER_TYPES);
        failTyped(id, token, code, task.get("task_type").toString());
    }

    @Transactional
    public void failTyped(String id, String token, String code, String type) {
        var task = flow.requireLease(id, token, Set.of(type));
        if (!code.matches("[A-Z0-9_]{1,80}")) throw Values.bad("错误码只接受大写字母、数字和下划线");
        int count = taskRunMapper.failTask(code, now(), id, token, type, now());
        requireLease(count);
        flow.failed(task, "FAILED");
        if (type.equals(ReferenceVisionService.TYPE)) vision.state(id, "FAILED", code);
        audit(
                Set.of("AGENT_PLAN", ReferenceVisionService.TYPE).contains(type)
                        ? "harness"
                        : "worker",
                "TASK_FAILED",
                id);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void cancel(String id, String username) {
        var located = taskRunMapper.findTask(id);
        if (located.isEmpty()) throw Values.missing();
        var first = located.getFirst();
        authorize(first, username, false);
        String project =
                first.get("project_id") == null ? null : first.get("project_id").toString();
        if (project == null
                && Values.object(first.get("payload")).get("projectId") instanceof String legacy)
            project = legacy;
        if (project != null) access.edit(project, username);
        var rows = taskRunMapper.lockTask(id);
        if (rows.isEmpty()) throw Values.missing();
        var task = rows.getFirst();
        authorize(task, username, true);
        taskRunMapper.requestCancellation(now(), id);
        if (task.get("status").equals("QUEUED")) flow.failed(task, "CANCELLED");
        if (ReferenceVisionService.TYPE.equals(task.get("task_type"))
                && Set.of("QUEUED", "RUNNING").contains(task.get("status")))
            vision.state(
                    id,
                    task.get("status").equals("QUEUED") ? "CANCELLED" : "CANCEL_REQUESTED",
                    null);
        audit(username, "TASK_CANCEL_REQUESTED", id);
    }

    @Scheduled(fixedDelay = 15000)
    @Transactional
    public void recoverExpired() {
        var expired = taskRunMapper.lockExpiredTasks(now());
        for (var task : expired)
            if (ReferenceVisionService.TYPE.equals(task.get("task_type"))) {
                boolean cancelled = task.get("status").equals("CANCEL_REQUESTED");
                vision.state(
                        task.get("id").toString(),
                        cancelled ? "CANCELLED" : "FAILED",
                        cancelled ? null : "LEASE_EXPIRED");
                if (!cancelled) taskRunMapper.recordLeaseExpired((String) (task.get("id")));
            }
        for (var task : expired)
            if (task.get("status").equals("CANCEL_REQUESTED")
                    || ((Number) task.get("attempt")).intValue()
                            >= ((Number) task.get("max_attempts")).intValue())
                flow.failed(
                        task,
                        task.get("status").equals("CANCEL_REQUESTED") ? "CANCELLED" : "FAILED");
        taskRunMapper.recoverExpiredTasks(now(), now());
    }

    public void workerSeen(String workerId, List<String> capabilities) {
        String encoded = JSON.writeValueAsString(capabilities);
        int changed = workerNodeMapper.updateWorker(encoded, now(), workerId);
        if (changed == 0) {
            try {
                workerNodeMapper.insertWorker(workerId, encoded, now());
            } catch (org.springframework.dao.DuplicateKeyException ignored) {
                workerNodeMapper.updateWorkerAfterConflict(encoded, now(), workerId);
            }
        }
    }

    private void requireLease(int count) {
        if (count != 1) throw new ResponseStatusException(HttpStatus.CONFLICT, "任务租约已失效、已取消或结果已提交");
    }

    private void audit(String actor, String action, String id) {
        access.audit(actor, action, id);
    }

    private Timestamp now() {
        return Timestamp.from(Instant.now());
    }
}
