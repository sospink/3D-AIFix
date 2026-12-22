package com.reform.platform.modules.task.controller;

import com.reform.platform.common.Api;
import com.reform.platform.modules.task.dto.TaskRequests.Create;
import com.reform.platform.modules.task.service.TaskService;
import jakarta.validation.Valid;
import java.security.Principal;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/jobs")
public class TaskController {
    private final TaskService tasks;

    public TaskController(TaskService tasks) {
        this.tasks = tasks;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public Object create(@Valid @RequestBody Create input, Principal user) {
        String id =
                tasks.create(user.getName(), input.payload() == null ? Map.of() : input.payload());
        return Api.data(Map.of("id", id, "status", "QUEUED"));
    }

    @GetMapping("/{id}")
    public Object get(@PathVariable String id, Principal user) {
        return Api.data(tasks.get(id, user.getName()));
    }

    @GetMapping
    public Object list(
            Principal user,
            @RequestParam(required = false) String projectId,
            @RequestParam(required = false) String status,
            @RequestParam(defaultValue = "") String q,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size) {
        return Api.data(tasks.list(user.getName(), projectId, status, q, page, size));
    }

    @PostMapping("/{id}/cancel")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void cancel(@PathVariable String id, Principal user) {
        tasks.cancel(id, user.getName());
    }
}
