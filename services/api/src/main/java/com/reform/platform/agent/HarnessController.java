package com.reform.platform.agent;

import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import com.reform.platform.common.Api;
import com.reform.platform.task.TaskService;
import com.reform.platform.worker.WorkerController;

@RestController @RequestMapping("/internal/harness")
public class HarnessController {
  private final TaskService tasks;
  public HarnessController(TaskService tasks){this.tasks=tasks;}
  @PostMapping("/tasks/claim")
  public ResponseEntity<?> claim(@Valid @RequestBody WorkerController.Hello input){
    tasks.workerSeen("harness:"+input.workerId(),java.util.List.of("AGENT_PLAN"));
    var task=tasks.claimPlan("harness:"+input.workerId());
    return task==null?ResponseEntity.noContent().build():ResponseEntity.ok(Api.data(task));
  }
  @PostMapping("/tasks/{id}/heartbeat")
  public Object heartbeat(@PathVariable String id,@Valid @RequestBody WorkerController.Lease input){
    tasks.heartbeatTyped(id,input.leaseToken(),"AGENT_PLAN");return Api.data(java.util.Map.of("renewed",true));
  }
  @PostMapping("/tasks/{id}/complete")
  public Object complete(@PathVariable String id,@Valid @RequestBody WorkerController.Result input){
    tasks.completePlan(id,input.leaseToken(),input.result());return Api.data(java.util.Map.of("accepted",true));
  }
  @PostMapping("/tasks/{id}/fail")
  public Object fail(@PathVariable String id,@Valid @RequestBody WorkerController.Failure input){
    tasks.failTyped(id,input.leaseToken(),input.errorCode(),"AGENT_PLAN");return Api.data(java.util.Map.of("accepted",true));
  }
}
