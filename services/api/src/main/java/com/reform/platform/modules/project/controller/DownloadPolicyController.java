package com.reform.platform.modules.project.controller;

import com.reform.platform.common.Api;
import com.reform.platform.modules.project.service.DownloadPolicyService;
import com.reform.platform.modules.project.vo.DownloadPolicyView;
import java.security.Principal;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/projects/{id}/download-policy")
public class DownloadPolicyController {
    private final DownloadPolicyService policies;

    public DownloadPolicyController(DownloadPolicyService policies) {
        this.policies = policies;
    }

    @GetMapping
    public Object get(@PathVariable String id, Principal user) {
        return Api.data(DownloadPolicyView.from(policies.get(id, user.getName())));
    }

    @PutMapping
    public Object put(
            @PathVariable String id, @RequestBody Map<String, Object> input, Principal user) {
        return Api.data(DownloadPolicyView.from(policies.update(id, input, user.getName())));
    }
}
