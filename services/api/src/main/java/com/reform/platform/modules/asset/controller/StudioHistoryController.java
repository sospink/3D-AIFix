package com.reform.platform.modules.asset.controller;

import com.reform.platform.common.Api;
import com.reform.platform.modules.asset.service.StudioHistoryService;
import java.security.Principal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/assets/{asset}/studio")
public class StudioHistoryController {
    private final StudioHistoryService history;

    public StudioHistoryController(StudioHistoryService history) {
        this.history = history;
    }

    @GetMapping
    public Object snapshot(
            @PathVariable String asset,
            @RequestParam(defaultValue = "") String selected,
            @RequestParam(defaultValue = "") String task,
            Principal user) {
        return Api.data(history.snapshot(asset, selected, task, user.getName()));
    }

    @GetMapping("/history/{kind}")
    public Object page(
            @PathVariable String asset,
            @PathVariable String kind,
            @RequestParam(defaultValue = "") String exclude,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "8") int size,
            Principal user) {
        return Api.data(history.page(asset, kind, exclude, page, size, user.getName()));
    }
}
