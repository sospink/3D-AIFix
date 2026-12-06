package com.reform.platform.worker;
import java.util.List;
import java.util.Map;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import com.reform.platform.common.Api;
import com.reform.platform.task.TaskService;
import com.reform.platform.asset.WorkflowService;
import com.reform.platform.asset.AssetController;
import org.springframework.web.multipart.MultipartFile;
@RestController @RequestMapping("/internal/worker")
public class WorkerController {
  private final TaskService tasks;private final WorkflowService flow;
  public WorkerController(TaskService tasks,WorkflowService flow){this.tasks=tasks;this.flow=flow;}
  public record Hello(@NotBlank @Size(max=100) String workerId,@NotNull @Size(max=16) List<String> capabilities){}
  public record Lease(@NotBlank String leaseToken){}
  public record Result(@NotBlank String leaseToken,@NotNull Map<String,Object> result){}
  public record Failure(@NotBlank String leaseToken,@NotBlank @Size(max=80) String errorCode){}
  @PostMapping("/heartbeat") public Object seen(@Valid @RequestBody Hello input){tasks.workerSeen(input.workerId(),input.capabilities());return Api.data(Map.of("registered",true));}
  @PostMapping("/tasks/claim") public ResponseEntity<?> claim(@Valid @RequestBody Hello input){
    tasks.workerSeen(input.workerId(),input.capabilities());
    var claim=tasks.claim(input.workerId(),input.capabilities());
    return claim==null?ResponseEntity.noContent().build():ResponseEntity.ok(Api.data(claim));
  }
  @PostMapping("/tasks/{id}/heartbeat") public Object heartbeat(@PathVariable String id,@Valid @RequestBody Lease input){tasks.heartbeat(id,input.leaseToken());return Api.data(Map.of("renewed",true));}
  @PostMapping("/tasks/{id}/complete") public Object complete(@PathVariable String id,@Valid @RequestBody Result input){tasks.complete(id,input.leaseToken(),input.result());return Api.data(Map.of("accepted",true));}
  @PostMapping("/tasks/{id}/fail") public Object fail(@PathVariable String id,@Valid @RequestBody Failure input){tasks.fail(id,input.leaseToken(),input.errorCode());return Api.data(Map.of("accepted",true));}
  @GetMapping("/tasks/{id}/input") public ResponseEntity<byte[]> input(@PathVariable String id,@RequestHeader("X-Task-Lease") String lease){return AssetController.response(flow.taskInput(id,lease));}
  @PostMapping(value="/tasks/{id}/artifacts",consumes="multipart/form-data") public Object artifact(@PathVariable String id,@RequestParam String leaseToken,@RequestParam String role,@RequestParam MultipartFile file){return Api.data(flow.artifact(id,leaseToken,role,file));}
}
