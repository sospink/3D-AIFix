package com.reform.platform.project;

import java.security.Principal;
import java.util.Map;
import org.springframework.web.bind.annotation.*;
import com.reform.platform.common.Api;

@RestController
@RequestMapping("/api/v1/projects/{id}/download-policy")
public class DownloadPolicyController {
  private final DownloadPolicyService policies;
  public DownloadPolicyController(DownloadPolicyService policies){this.policies=policies;}
  @GetMapping public Object get(@PathVariable String id,Principal user){return Api.data(policies.get(id,user.getName()));}
  @PutMapping public Object put(@PathVariable String id,@RequestBody Map<String,Object> input,Principal user){return Api.data(policies.update(id,input,user.getName()));}
}
