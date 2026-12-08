package com.reform.platform.modules.system.controller;

import com.reform.platform.common.Api;
import com.reform.platform.common.response.ApiResponse;
import com.reform.platform.modules.system.service.IntegrationSettingsService;
import com.reform.platform.modules.system.service.IntegrationSettingsService.Change;
import com.reform.platform.modules.system.service.IntegrationSettingsService.Settings;
import java.io.IOException;
import java.security.Principal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/system/admin/integrations")
public class IntegrationSettingsController {
    private final IntegrationSettingsService settings;

    public IntegrationSettingsController(IntegrationSettingsService settings) {
        this.settings = settings;
    }

    @GetMapping("/{group}")
    public ApiResponse<Settings> get(Principal actor, @PathVariable String group)
            throws IOException {
        return Api.data(settings.get(actor.getName(), group));
    }

    @PutMapping("/{group}")
    public ApiResponse<Settings> save(
            Principal actor, @PathVariable String group, @RequestBody Change body)
            throws IOException {
        return Api.data(settings.save(actor.getName(), group, body));
    }
}
