package com.reform.platform.asset;

import java.security.Principal;
import java.util.Map;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import com.reform.platform.common.Api;

@RestController @RequestMapping("/api/v1")
public class AssetController {
  private final WorkflowService flow;
  public AssetController(WorkflowService flow){this.flow=flow;}
  public record Goal(@NotBlank @Size(max=2000) String goal,String templateId,Object templateRevision){}
  public record Rename(@NotBlank @Size(max=160) String name){}
  public record Approve(boolean assumptionsConfirmed,Map<String,Object> parameters){}
  public record Decision(@NotBlank String candidateVersionId,@NotBlank String decision,@NotBlank @Size(max=2000) String note){}
  @GetMapping("/assets") public Object list(@RequestParam String projectId,@RequestParam(defaultValue="") String q,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int size,Principal user){return Api.data(flow.list(projectId,q,page,size,user.getName()));}
  @PostMapping(value="/assets",consumes=MediaType.MULTIPART_FORM_DATA_VALUE) @ResponseStatus(HttpStatus.CREATED)
  public Object upload(@RequestParam String projectId,@RequestParam String name,@RequestParam String units,@RequestParam String upAxis,@RequestParam MultipartFile file,Principal user){return Api.data(flow.upload(projectId,name,units,upAxis,file,user.getName()));}
  @PostMapping(value="/assets/{id}/versions",consumes=MediaType.MULTIPART_FORM_DATA_VALUE) @ResponseStatus(HttpStatus.CREATED)
  public Object uploadVersion(@PathVariable String id,@RequestParam String units,@RequestParam String upAxis,@RequestParam MultipartFile file,Principal user){return Api.data(flow.uploadVersion(id,units,upAxis,file,user.getName()));}
  @GetMapping("/assets/{id}") public Object detail(@PathVariable String id,Principal user){return Api.data(flow.detail(id,user.getName()));}
  @PatchMapping("/assets/{id}") public Object rename(@PathVariable String id,@Valid @RequestBody Rename input,Principal user){return Api.data(flow.rename(id,input.name(),user.getName()));}
  @DeleteMapping("/assets/{id}") @ResponseStatus(HttpStatus.NO_CONTENT) public void delete(@PathVariable String id,Principal user){flow.deleteAsset(id,user.getName());}
  @GetMapping("/files/{id}/content") public ResponseEntity<byte[]> content(@PathVariable String id,Principal user){return response(flow.download(id,user.getName()));}
  @PostMapping("/assets/{id}/analyze") @ResponseStatus(HttpStatus.CREATED) public Object analyze(@PathVariable String id,Principal user){return Api.data(flow.analyze(id,user.getName()));}
  @PostMapping("/assets/{id}/plans") @ResponseStatus(HttpStatus.CREATED) public Object plan(@PathVariable String id,@Valid @RequestBody Goal input,Principal user){return Api.data(flow.createPlan(id,input.goal(),input.templateId(),input.templateRevision(),user.getName()));}
  @GetMapping("/plans/{id}") public Object plan(@PathVariable String id,Principal user){return Api.data(flow.plan(id,user.getName()));}
  @PostMapping("/plans/{id}/approve") public Object approve(@PathVariable String id,@RequestBody Approve input,Principal user){return Api.data(flow.approve(id,input.assumptionsConfirmed(),input.parameters(),user.getName()));}
  @PostMapping("/assets/{id}/decisions") @ResponseStatus(HttpStatus.CREATED) public Object decide(@PathVariable String id,@Valid @RequestBody Decision input,Principal user){return Api.data(flow.decide(id,input.candidateVersionId(),input.decision(),input.note(),user.getName()));}
  @GetMapping("/archives") public Object archives(@RequestParam String projectId,@RequestParam(defaultValue="") String q,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int size,Principal user){return Api.data(flow.archives(projectId,q,page,size,user.getName()));}
  @GetMapping("/archives/{id}") public Object archive(@PathVariable String id,Principal user){return Api.data(flow.archive(id,user.getName()));}
  @GetMapping("/archives/{id}/manifest") public ResponseEntity<byte[]> manifest(@PathVariable String id,Principal user){
    byte[] bytes=com.reform.platform.common.Values.encode(flow.archive(id,user.getName()).get("manifest")).getBytes(java.nio.charset.StandardCharsets.UTF_8);
    return ResponseEntity.ok().contentType(MediaType.APPLICATION_JSON).cacheControl(org.springframework.http.CacheControl.noStore()).header(HttpHeaders.CONTENT_DISPOSITION,ContentDisposition.attachment().filename("reform-"+id+".json").build().toString()).body(bytes);
  }
  public static ResponseEntity<byte[]> response(WorkflowService.Download file){
    String type=file.format().equals("glb")?"model/gltf-binary":file.format().equals("json")?"application/json":"application/octet-stream";
    return ResponseEntity.ok().contentType(MediaType.parseMediaType(type)).cacheControl(org.springframework.http.CacheControl.noStore()).header(HttpHeaders.CONTENT_DISPOSITION,ContentDisposition.attachment().filename(file.name(),java.nio.charset.StandardCharsets.UTF_8).build().toString()).header("X-Content-Type-Options","nosniff").body(file.bytes());
  }
}
