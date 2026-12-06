package com.reform.platform.asset;

import java.nio.charset.StandardCharsets;
import java.security.Principal;
import java.util.List;
import java.util.Map;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import com.reform.platform.common.Api;

@RestController @RequestMapping("/api/v1/assets/{assetId}/versions/{versionId}")
public class VersionContextController {
  private final VersionContextService contexts;
  public VersionContextController(VersionContextService contexts){this.contexts=contexts;}
  public record Selection(@NotNull Object revision,List<Map<String,Object>> selections,String protectionNote){}
  public record Reference(@NotNull Object revision,String kind,String title,String description,List<Map<String,Object>> dimensions){}
  public record Edit(@NotNull Object revision,String title,String description,List<Map<String,Object>> dimensions){}
  @GetMapping("/context") public Object get(@PathVariable String assetId,@PathVariable String versionId,Principal user){return Api.data(contexts.bundle(assetId,versionId,user.getName()));}
  @PutMapping("/context") public Object put(@PathVariable String assetId,@PathVariable String versionId,@Valid @RequestBody Selection input,Principal user){return Api.data(contexts.update(assetId,versionId,revision(input.revision()),input.selections(),input.protectionNote(),user.getName()));}
  @PostMapping(value="/references",consumes=MediaType.APPLICATION_JSON_VALUE) public Object reference(@PathVariable String assetId,@PathVariable String versionId,@Valid @RequestBody Reference input,Principal user){return Api.data(contexts.create(assetId,versionId,revision(input.revision()),input.kind(),input.title(),input.description(),input.dimensions(),user.getName()));}
  @PostMapping(value="/references",consumes=MediaType.MULTIPART_FORM_DATA_VALUE) public Object image(@PathVariable String assetId,@PathVariable String versionId,@RequestParam String revision,@RequestParam String title,@RequestParam(defaultValue="") String description,@RequestParam MultipartFile file,Principal user){return Api.data(contexts.image(assetId,versionId,revisionParameter(revision),title,description,file,user.getName()));}
  @PatchMapping("/references/{id}") public Object edit(@PathVariable String assetId,@PathVariable String versionId,@PathVariable String id,@Valid @RequestBody Edit input,Principal user){return Api.data(contexts.edit(assetId,versionId,id,revision(input.revision()),input.title(),input.description(),input.dimensions(),user.getName()));}
  @DeleteMapping("/references/{id}") public Object delete(@PathVariable String assetId,@PathVariable String versionId,@PathVariable String id,@RequestParam String revision,Principal user){return Api.data(contexts.delete(assetId,versionId,id,revisionParameter(revision),user.getName()));}
  @GetMapping("/references/{id}/content") public ResponseEntity<byte[]> content(@PathVariable String assetId,@PathVariable String versionId,@PathVariable String id,@RequestParam(defaultValue="false") boolean download,Principal user){
    var image=contexts.content(assetId,versionId,id,user.getName());
    var disposition=(download?ContentDisposition.attachment():ContentDisposition.inline()).filename(image.name(),StandardCharsets.UTF_8).build();
    return ResponseEntity.ok().contentType(MediaType.parseMediaType(image.mimeType())).cacheControl(CacheControl.noStore()).header(HttpHeaders.CONTENT_DISPOSITION,disposition.toString()).header("X-Content-Type-Options","nosniff").body(image.bytes());
  }
  private static int revision(Object value){
    if(!(value instanceof Integer||value instanceof Long||value instanceof java.math.BigInteger))throw com.reform.platform.common.Values.bad("revision必须为非负JSON整数");
    try{int result=new java.math.BigInteger(value.toString()).intValueExact();if(result<0||result==Integer.MAX_VALUE)throw new ArithmeticException();return result;}
    catch(ArithmeticException error){throw com.reform.platform.common.Values.bad("revision超出允许范围");}
  }
  private static int revisionParameter(String value){
    if(value==null||!value.matches("0|[1-9][0-9]{0,9}"))throw com.reform.platform.common.Values.bad("revision必须为非负整数");
    return revision(new java.math.BigInteger(value));
  }
}
