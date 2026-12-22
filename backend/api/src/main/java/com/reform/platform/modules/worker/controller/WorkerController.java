package com.reform.platform.modules.worker.controller;

import com.reform.platform.common.Api;
import com.reform.platform.common.http.ModelDownloadResponse;
import com.reform.platform.modules.repair.service.WorkflowService;
import com.reform.platform.modules.task.service.TaskService;
import com.reform.platform.modules.worker.dto.WorkerProtocol.Failure;
import com.reform.platform.modules.worker.dto.WorkerProtocol.Hello;
import com.reform.platform.modules.worker.dto.WorkerProtocol.Lease;
import com.reform.platform.modules.worker.dto.WorkerProtocol.RepairProgress;
import com.reform.platform.modules.worker.dto.WorkerProtocol.Result;
import jakarta.validation.Valid;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/internal/worker")
public class WorkerController {
    private final TaskService tasks;
    private final WorkflowService flow;

    public WorkerController(TaskService tasks, WorkflowService flow) {
        this.tasks = tasks;
        this.flow = flow;
    }

    @PostMapping("/heartbeat")
    public Object seen(@Valid @RequestBody Hello input) {
        tasks.workerSeen(input.workerId(), input.capabilities());
        return Api.data(Map.of("registered", true));
    }

    @PostMapping("/tasks/claim")
    public ResponseEntity<?> claim(@Valid @RequestBody Hello input) {
        tasks.workerSeen(input.workerId(), input.capabilities());
        var claim = tasks.claim(input.workerId(), input.capabilities());
        return claim == null
                ? ResponseEntity.noContent().build()
                : ResponseEntity.ok(Api.data(claim));
    }

    @PostMapping("/tasks/{id}/heartbeat")
    public Object heartbeat(@PathVariable String id, @Valid @RequestBody Lease input) {
        tasks.heartbeat(id, input.leaseToken());
        return Api.data(Map.of("renewed", true));
    }

    @PostMapping("/tasks/{id}/complete")
    public Object complete(@PathVariable String id, @Valid @RequestBody Result input) {
        tasks.complete(id, input.leaseToken(), input.result());
        return Api.data(Map.of("accepted", true));
    }

    @PostMapping("/tasks/{id}/progress")
    public Object progress(@PathVariable String id, @Valid @RequestBody RepairProgress input) {
        tasks.recordRepairProgress(id, input.leaseToken(), input.stage(), input.repairedLoops());
        return Api.data(Map.of("accepted", true));
    }

    @PostMapping("/tasks/{id}/fail")
    public Object fail(@PathVariable String id, @Valid @RequestBody Failure input) {
        tasks.fail(id, input.leaseToken(), input.errorCode());
        return Api.data(Map.of("accepted", true));
    }

    @GetMapping("/tasks/{id}/input")
    public ResponseEntity<org.springframework.core.io.InputStreamResource> input(
            @PathVariable String id, @RequestHeader("X-Task-Lease") String lease) {
        return ModelDownloadResponse.of(flow.taskInput(id, lease));
    }

    @PostMapping(value = "/tasks/{id}/artifacts", consumes = "multipart/form-data")
    public Object artifact(
            @PathVariable String id,
            @RequestParam String leaseToken,
            @RequestParam String role,
            @RequestParam MultipartFile file) {
        return Api.data(flow.artifact(id, leaseToken, role, file));
    }
}
