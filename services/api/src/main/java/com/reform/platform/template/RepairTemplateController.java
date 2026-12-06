package com.reform.platform.template;

import java.security.Principal;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import com.reform.platform.common.Api;

@RestController
@RequestMapping("/api/v1/projects/{projectId}/repair-templates")
public class RepairTemplateController {
  private final RepairTemplateService templates;
  public RepairTemplateController(RepairTemplateService templates){this.templates=templates;}
  @GetMapping public Object list(@PathVariable String projectId,@RequestParam(defaultValue="") String q,@RequestParam(defaultValue="") String enabled,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int size,Principal user){
    return Api.data(templates.list(projectId,user.getName(),q,enabled,page,size));
  }
  @PostMapping @ResponseStatus(HttpStatus.CREATED) public Object create(@PathVariable String projectId,@RequestBody Map<String,Object> input,Principal user){
    return Api.data(templates.create(projectId,input,user.getName()));
  }
  @GetMapping("/{id}") public Object get(@PathVariable String projectId,@PathVariable String id,Principal user){
    return Api.data(templates.get(projectId,id,user.getName()));
  }
  @GetMapping("/{id}/revisions") public Object revisions(@PathVariable String projectId,@PathVariable String id,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int size,Principal user){
    return Api.data(templates.revisions(projectId,id,user.getName(),page,size));
  }
  @PatchMapping("/{id}") public Object update(@PathVariable String projectId,@PathVariable String id,@RequestBody Map<String,Object> input,Principal user){
    return Api.data(templates.update(projectId,id,input,user.getName()));
  }
  @DeleteMapping("/{id}") @ResponseStatus(HttpStatus.NO_CONTENT) public void delete(@PathVariable String projectId,@PathVariable String id,@RequestParam String revision,Principal user){
    templates.delete(projectId,id,RepairTemplateService.revisionParameter(revision),user.getName());
  }
}
