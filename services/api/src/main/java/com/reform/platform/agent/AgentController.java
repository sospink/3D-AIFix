package com.reform.platform.agent;

import java.security.Principal;
import java.util.Map;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import com.reform.platform.common.Api;
import com.reform.platform.task.TaskService;

@RestController @RequestMapping("/api/v1/agent/plans")
public class AgentController {
  private final TaskService tasks;
  private final JdbcTemplate db;
  private final boolean enabled;
  public AgentController(TaskService tasks,JdbcTemplate db,@Value("${app.harness-enabled:false}") boolean enabled){
    this.tasks=tasks;this.db=db;this.enabled=enabled;
  }
  public record Input(@NotBlank @Size(max=64) String projectId,
      @NotBlank @Size(max=100) String assetVersionId,
      @NotBlank @Size(max=2000) String goal,
      @NotBlank @Size(max=4000) String analysisSummary){}
  @PostMapping @ResponseStatus(HttpStatus.CREATED)
  public Object create(@Valid @RequestBody Input input,Principal user){
    if(!enabled)throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"Harness尚未配置启用");
    Integer count=db.queryForObject("SELECT COUNT(*) FROM projects WHERE id=? AND owner_username=?",Integer.class,input.projectId(),user.getName());
    if(count==null || count!=1)throw new ResponseStatusException(HttpStatus.NOT_FOUND,"项目不存在或无访问权限");
    String id=tasks.createPlan(user.getName(),Map.of(
        "projectId",input.projectId(),"assetVersionId",input.assetVersionId(),
        "goal",input.goal(),"analysisSummary",input.analysisSummary(),
        "evidenceSource","USER_PROVIDED_SUMMARY"));
    return Api.data(Map.of("id",id,"status","QUEUED","evidenceSource","USER_PROVIDED_SUMMARY"));
  }
}
