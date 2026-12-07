package com.reform.platform.modules.workspace.controller;

import com.reform.platform.common.Api;
import com.reform.platform.common.response.ApiResponse;
import com.reform.platform.modules.workspace.service.WorkspaceOverviewService;
import com.reform.platform.modules.workspace.vo.ProjectOverviewView;
import java.security.Principal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class WorkspaceOverviewController {
    private final WorkspaceOverviewService overview;

    public WorkspaceOverviewController(WorkspaceOverviewService overview) {
        this.overview = overview;
    }

    @GetMapping("/api/v1/projects/{id}/overview")
    public ApiResponse<ProjectOverviewView> overview(
            @PathVariable String id, @RequestParam(defaultValue = "7") int days, Principal user) {
        return Api.data(overview.get(id, days, user.getName()));
    }
}
