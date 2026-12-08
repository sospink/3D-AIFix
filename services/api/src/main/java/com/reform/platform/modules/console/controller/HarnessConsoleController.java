package com.reform.platform.modules.console.controller;

import com.reform.platform.common.Api;
import com.reform.platform.modules.console.service.HarnessConsoleService;
import com.reform.platform.modules.console.service.ProjectConsoleAccess;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import java.security.Principal;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/agent/console")
public class HarnessConsoleController {
    private final HarnessConsoleService console;
    private final ProjectConsoleAccess projectAccess;

    public HarnessConsoleController(
            HarnessConsoleService console, ProjectConsoleAccess projectAccess) {
        this.console = console;
        this.projectAccess = projectAccess;
    }

    public record Launch(@NotBlank @Pattern(regexp = "[A-Za-z0-9_-]{1,64}") String projectId) {}

    @GetMapping("/access")
    public ResponseEntity<?> access(
            @RequestParam String projectId,
            @RequestParam(required = false) String assetId,
            @RequestParam(required = false) String assetVersionId,
            Principal user) {
        return response(projectAccess.resolve(user.getName(), projectId, assetId, assetVersionId));
    }

    @GetMapping("/authorize")
    public ResponseEntity<?> authorize(@RequestParam String projectId, Principal user) {
        return response(console.authorize(user.getName(), projectId));
    }

    @GetMapping("/status")
    public ResponseEntity<?> status(@RequestParam String projectId, Principal user) {
        return response(console.status(user.getName(), projectId));
    }

    @PostMapping("/launch")
    public ResponseEntity<?> launch(@Valid @RequestBody Launch input, Principal user) {
        return response(console.launch(user.getName(), input.projectId()));
    }

    private static ResponseEntity<?> response(Object value) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .header("Pragma", "no-cache")
                .body(Api.data(value));
    }
}
