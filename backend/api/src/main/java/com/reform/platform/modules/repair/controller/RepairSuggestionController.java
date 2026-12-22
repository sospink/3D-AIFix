package com.reform.platform.modules.repair.controller;

import com.reform.platform.common.Api;
import com.reform.platform.modules.repair.dto.SuggestionPlanRequest;
import com.reform.platform.modules.repair.service.RepairSuggestionService;
import jakarta.validation.Valid;
import java.security.Principal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/assets/{asset}/versions/{version}/repair-suggestions")
public class RepairSuggestionController {
    private final RepairSuggestionService suggestions;

    public RepairSuggestionController(RepairSuggestionService suggestions) {
        this.suggestions = suggestions;
    }

    @GetMapping
    public Object current(
            @PathVariable String asset, @PathVariable String version, Principal user) {
        return Api.data(suggestions.current(asset, version, user.getName()));
    }

    @PostMapping
    public Object recognize(
            @PathVariable String asset,
            @PathVariable String version,
            @RequestParam(required = false) String previousPlanId,
            Principal user) {
        return Api.data(suggestions.recognize(asset, version, previousPlanId, user.getName()));
    }

    @PostMapping("/{id}/plans")
    public Object generate(
            @PathVariable String asset,
            @PathVariable String version,
            @PathVariable String id,
            @Valid @RequestBody SuggestionPlanRequest input,
            Principal user) {
        return Api.data(suggestions.generate(asset, version, id, input, user.getName()));
    }
}
