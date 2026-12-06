package com.reform.platform.upload;

import java.security.Principal;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import com.reform.platform.common.Api;

@RestController
@RequestMapping("/api/v1/upload-sessions")
public class UploadSessionController {
  private final UploadSessionService uploads;
  public UploadSessionController(UploadSessionService uploads){this.uploads=uploads;}
  @PostMapping @ResponseStatus(HttpStatus.CREATED)
  public Object create(@RequestBody Map<String,Object> input,Principal user){return Api.data(uploads.create(input,user.getName()));}
  @GetMapping
  public Object list(@RequestParam String projectId,@RequestParam(required=false) String status,
      @RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="12") int size,Principal user){
    return Api.data(uploads.list(projectId,status==null?"ALL":status,page,size,user.getName()));
  }
  @GetMapping("/{id}")
  public Object get(@PathVariable String id,Principal user){return Api.data(uploads.get(id,user.getName()));}
  @PutMapping(value="/{id}/chunks/{index}",consumes=MediaType.MULTIPART_FORM_DATA_VALUE)
  public Object chunk(@PathVariable String id,@PathVariable int index,@RequestParam String sha256,
      @RequestParam MultipartFile file,Principal user){return Api.data(uploads.chunk(id,index,sha256,file,user.getName()));}
  @PostMapping("/{id}/complete")
  public Object complete(@PathVariable String id,Principal user){return Api.data(uploads.complete(id,user.getName()));}
  @DeleteMapping("/{id}") @ResponseStatus(HttpStatus.NO_CONTENT)
  public void cancel(@PathVariable String id,Principal user){uploads.cancel(id,user.getName());}
}
