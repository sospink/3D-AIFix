package com.reform.platform.modules.asset.controller;

import com.reform.platform.common.Api;
import com.reform.platform.modules.asset.dto.AssemblyRequest;
import com.reform.platform.modules.asset.service.WorkingVersionService;
import jakarta.validation.Valid;
import java.security.Principal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/assets/{asset}/versions/{version}/preset-assembly")
public class AssemblyController {
    private final WorkingVersionService service;

    public AssemblyController(WorkingVersionService service) {
        this.service = service;
    }

    @GetMapping
    public Object options(
            @PathVariable String asset, @PathVariable String version, Principal user) {
        return Api.data(service.assemblyOptions(asset, version, user.getName()));
    }

    @PostMapping
    public Object assemble(
            @PathVariable String asset,
            @PathVariable String version,
            @Valid @RequestBody AssemblyRequest request,
            Principal user) {
        return Api.data(service.assemble(asset, version, request, user.getName()));
    }
}
