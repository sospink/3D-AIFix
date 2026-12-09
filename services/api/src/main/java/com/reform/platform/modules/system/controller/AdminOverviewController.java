package com.reform.platform.modules.system.controller;

import com.reform.platform.common.Api;
import com.reform.platform.common.response.ApiResponse;
import com.reform.platform.modules.system.service.AdminOverviewService;
import com.reform.platform.modules.system.vo.AdminOverviewView;
import java.security.Principal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/system/admin")
public class AdminOverviewController {
    private final AdminOverviewService overview;

    public AdminOverviewController(AdminOverviewService overview) {
        this.overview = overview;
    }

    @GetMapping("/overview")
    public ApiResponse<AdminOverviewView> get(
            Principal actor,
            @RequestParam(defaultValue = "7") int days,
            @RequestParam(defaultValue = "1") int nodePage,
            @RequestParam(defaultValue = "1") int attentionPage,
            @RequestParam(defaultValue = "8") int size) {
        return Api.data(overview.get(days, actor.getName(), nodePage, attentionPage, size));
    }
}
