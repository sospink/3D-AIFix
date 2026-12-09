package com.reform.platform.modules.exhibit.controller;

import com.reform.platform.common.Api;
import com.reform.platform.common.response.ApiResponse;
import com.reform.platform.modules.exhibit.dto.ExhibitStageProtocol.*;
import com.reform.platform.modules.exhibit.service.ExhibitStageService;
import java.security.Principal;
import java.util.List;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/showcase-versions/{version}/stages")
public class ExhibitStagesController {
    private final ExhibitStageService stages;

    public ExhibitStagesController(ExhibitStageService stages) {
        this.stages = stages;
    }

    @GetMapping
    public ApiResponse<List<View>> list(@PathVariable String version, Principal actor) {
        return Api.data(stages.list(version, actor.getName()));
    }

    @GetMapping("/quota")
    public ApiResponse<Quota> quota(@PathVariable String version, Principal actor) {
        return Api.data(stages.quota(version, actor.getName()));
    }

    @GetMapping("/history")
    public ApiResponse<ExhibitStageService.StagePage> history(
            @PathVariable String version,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "8") int size,
            @RequestParam(defaultValue = "false") boolean scenes,
            Principal actor) {
        return Api.data(stages.page(version, actor.getName(), page, size, scenes));
    }

    @GetMapping("/activity")
    public ApiResponse<List<View>> activity(
            @PathVariable String version,
            @RequestParam(required = false) List<String> pinned,
            Principal actor) {
        return Api.data(
                stages.activity(version, actor.getName(), pinned == null ? List.of() : pinned));
    }

    @GetMapping("/by-request/{key}")
    public ApiResponse<View> receipt(
            @PathVariable String version, @PathVariable String key, Principal actor) {
        return Api.data(stages.receiptByKey(version, key, actor.getName()));
    }

    @PostMapping
    public ApiResponse<View> submit(
            @PathVariable String version, @RequestBody Submit cmd, Principal actor) {
        return Api.data(stages.submit(version, actor.getName(), cmd));
    }

    @PostMapping("/{id}/cancel")
    public ApiResponse<View> cancel(
            @PathVariable String version,
            @PathVariable String id,
            @RequestBody Revision cmd,
            Principal actor) {
        return Api.data(stages.cancel(version, id, actor.getName(), cmd));
    }

    @PostMapping("/{id}/reconcile")
    public ApiResponse<View> resolve(
            @PathVariable String version,
            @PathVariable String id,
            @RequestBody Resolve cmd,
            Principal actor) {
        return Api.data(stages.resolve(version, id, actor.getName(), cmd));
    }

    @PostMapping("/{id}/resume")
    public ApiResponse<View> resume(
            @PathVariable String version,
            @PathVariable String id,
            @RequestBody Revision cmd,
            Principal actor) {
        return Api.data(stages.resume(version, id, actor.getName(), cmd));
    }
}
