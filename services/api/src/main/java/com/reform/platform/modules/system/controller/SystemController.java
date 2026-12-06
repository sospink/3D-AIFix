package com.reform.platform.modules.system.controller;

import com.reform.platform.common.Api;
import com.reform.platform.common.response.ApiResponse;
import com.reform.platform.modules.system.service.SystemService;
import com.reform.platform.modules.system.vo.StorageProbe;
import com.reform.platform.modules.system.vo.SystemResources;
import com.reform.platform.modules.system.vo.SystemStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/system")
public class SystemController {
    private final SystemService system;

    public SystemController(SystemService system) {
        this.system = system;
    }

    @GetMapping("/status")
    public ApiResponse<SystemStatus> status() {
        return Api.data(system.status());
    }

    @PostMapping("/storage-probe")
    public ApiResponse<StorageProbe> probe() {
        return Api.data(system.probeStorage());
    }

    @GetMapping("/resources")
    public ApiResponse<SystemResources> resources() {
        return Api.data(system.resources());
    }
}
