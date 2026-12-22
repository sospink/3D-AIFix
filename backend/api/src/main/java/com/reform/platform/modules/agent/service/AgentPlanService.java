package com.reform.platform.modules.agent.service;

import com.reform.platform.modules.agent.dto.AgentPlanRequest;
import com.reform.platform.modules.agent.vo.AgentPlanResponse;
import com.reform.platform.modules.project.mapper.ProjectMapper;
import com.reform.platform.modules.task.domain.TaskStatus;
import com.reform.platform.modules.task.service.TaskService;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/** Preserves the original owner-only legacy summary planning entry point. */
@Service
public class AgentPlanService {
    private final TaskService tasks;
    private final ProjectMapper projects;
    private final boolean enabled;

    public AgentPlanService(
            TaskService tasks,
            ProjectMapper projects,
            @Value("${app.harness-enabled:false}") boolean enabled) {
        this.tasks = tasks;
        this.projects = projects;
        this.enabled = enabled;
    }

    public AgentPlanResponse create(AgentPlanRequest input, String username) {
        if (!enabled) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Harness尚未配置启用");
        }
        long count = projects.countOwnedProject(input.projectId(), username);
        if (count != 1) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "项目不存在或无访问权限");
        }
        String taskId =
                tasks.createPlan(
                        username,
                        Map.of(
                                "projectId",
                                input.projectId(),
                                "assetVersionId",
                                input.assetVersionId(),
                                "goal",
                                input.goal(),
                                "analysisSummary",
                                input.analysisSummary(),
                                "evidenceSource",
                                "USER_PROVIDED_SUMMARY"));
        return new AgentPlanResponse(taskId, TaskStatus.QUEUED.name(), "USER_PROVIDED_SUMMARY");
    }
}
