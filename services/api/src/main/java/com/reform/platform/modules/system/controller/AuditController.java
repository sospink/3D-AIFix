package com.reform.platform.modules.system.controller;

import com.reform.platform.common.Api;
import com.reform.platform.common.response.ApiResponse;
import com.reform.platform.modules.system.service.AuditQueryService;
import com.reform.platform.modules.system.vo.AuditPage;
import java.security.Principal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/audit")
public class AuditController {
    private final AuditQueryService events;

    public AuditController(AuditQueryService events) {
        this.events = events;
    }

    @GetMapping
    public ApiResponse<AuditPage> list(
            Principal actor,
            @RequestParam(required = false) String projectId,
            @RequestParam(defaultValue = "") String q,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size) {
        return Api.data(events.list(actor.getName(), projectId, q, page, size));
    }
}
