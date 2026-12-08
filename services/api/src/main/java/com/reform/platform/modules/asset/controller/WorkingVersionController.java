package com.reform.platform.modules.asset.controller;

import com.reform.platform.common.Api;
import com.reform.platform.modules.asset.dto.WorkingVersionRequest;
import com.reform.platform.modules.asset.service.WorkingVersionService;
import java.security.Principal;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/assets/{id}/working-versions")
public class WorkingVersionController {
    private final WorkingVersionService versions;

    public WorkingVersionController(WorkingVersionService versions) {
        this.versions = versions;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public Object create(
            @PathVariable String id, @RequestBody Map<String, Object> input, Principal actor) {
        return Api.data(versions.create(id, WorkingVersionRequest.parse(input), actor.getName()));
    }
}
