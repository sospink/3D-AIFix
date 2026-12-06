package com.reform.platform.modules.console.controller;

import com.reform.platform.common.Api;
import com.reform.platform.modules.console.service.HarnessConsoleService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import java.security.Principal;
import java.util.Map;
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

    public HarnessConsoleController(HarnessConsoleService console) {
        this.console = console;
    }

    public record Launch(@NotBlank @Pattern(regexp = "[A-Za-z0-9_-]{1,64}") String projectId) {}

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

    private static ResponseEntity<?> response(Map<String, Object> value) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .header("Pragma", "no-cache")
                .body(Api.data(value));
    }
}
