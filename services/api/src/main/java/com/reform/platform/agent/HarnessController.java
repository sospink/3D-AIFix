package com.reform.platform.agent;

import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import com.reform.platform.common.Api;
import com.reform.platform.task.TaskService;
import com.reform.platform.worker.WorkerController;
import com.reform.platform.vision.ReferenceVisionService;
import org.springframework.http.MediaType;
import org.springframework.http.CacheControl;

@RestController @RequestMapping("/internal/harness")
public class HarnessController {
  private final TaskService tasks;
  private final ReferenceVisionService vision;
  public HarnessController(TaskService tasks,ReferenceVisionService vision){this.tasks=tasks;this.vision=vision;}
  @PostMapping("/tasks/claim")
  public ResponseEntity<?> claim(@Valid @RequestBody WorkerController.Hello input){
    var capabilities=input.capabilities().stream().filter(type->type.equals("AGENT_PLAN")||(type.equals(ReferenceVisionService.TYPE)&&vision.available())).distinct().toList();
    tasks.workerSeen("harness:"+input.workerId(),capabilities);
    var task=tasks.claimHarness("harness:"+input.workerId(),capabilities);
    return task==null?ResponseEntity.noContent().build():ResponseEntity.ok(Api.data(task));
  }
  @PostMapping("/tasks/{id}/heartbeat")
  public Object heartbeat(@PathVariable String id,@Valid @RequestBody WorkerController.Lease input){
    tasks.heartbeatHarness(id,input.leaseToken());return Api.data(java.util.Map.of("renewed",true));
  }
  @PostMapping("/tasks/{id}/complete")
  public Object complete(@PathVariable String id,@Valid @RequestBody WorkerController.Result input){
    tasks.completeHarness(id,input.leaseToken(),input.result());return Api.data(java.util.Map.of("accepted",true));
  }
  @PostMapping("/tasks/{id}/fail")
  public Object fail(@PathVariable String id,@Valid @RequestBody WorkerController.Failure input){
    tasks.failTyped(id,input.leaseToken(),input.errorCode(),tasks.harnessType(id));return Api.data(java.util.Map.of("accepted",true));
  }
  @GetMapping("/tasks/{id}/vision-image")
  public ResponseEntity<byte[]> image(@PathVariable String id,@RequestHeader("X-Task-Lease") String lease){
    var image=vision.image(id,lease);
    return ResponseEntity.ok().contentType(MediaType.IMAGE_JPEG).cacheControl(CacheControl.noStore())
        .header("X-Content-Type-Options","nosniff").header("X-Image-Sha256",image.sha256())
        .header("X-Source-Sha256",vision.sourceHashForTask(id))
        .header("X-Image-Width",Integer.toString(image.width())).header("X-Image-Height",Integer.toString(image.height())).body(image.bytes());
  }
}
