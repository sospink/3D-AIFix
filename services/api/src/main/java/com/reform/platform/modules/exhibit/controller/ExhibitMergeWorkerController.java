package com.reform.platform.modules.exhibit.controller;

import com.reform.platform.common.Api;
import com.reform.platform.common.Values;
import com.reform.platform.common.response.ApiResponse;
import com.reform.platform.modules.exhibit.dto.ExhibitStageProtocol.*;
import com.reform.platform.modules.exhibit.service.ExhibitStageService;
import java.io.IOException;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/internal/worker/showcase-stages")
public class ExhibitMergeWorkerController {
    private final ExhibitStageService stages;

    public ExhibitMergeWorkerController(ExhibitStageService stages) {
        this.stages = stages;
    }

    @PostMapping("/claim")
    public ResponseEntity<ApiResponse<Claim>> claim() {
        var r = stages.claim(true);
        return r == null
                ? ResponseEntity.noContent().build()
                : ResponseEntity.ok(Api.data(new Claim(r.id, r.leaseToken, 120, r.status)));
    }

    @PostMapping("/{id}/checked")
    public void checked(@PathVariable String id, @RequestHeader("X-Task-Lease") String token) {
        stages.checked(id, token);
    }

    @PostMapping("/{id}/heartbeat")
    public void heartbeat(@PathVariable String id, @RequestHeader("X-Task-Lease") String token) {
        stages.workerHeartbeat(id, token);
    }

    @GetMapping("/{id}/input/{kind}")
    public ResponseEntity<byte[]> input(
            @PathVariable String id,
            @PathVariable String kind,
            @RequestHeader("X-Task-Lease") String token) {
        return ResponseEntity.ok()
                .header("Cache-Control", "no-store")
                .body(stages.workerInput(id, token, kind));
    }

    @PostMapping(value = "/{id}/complete", consumes = "multipart/form-data")
    public void complete(
            @PathVariable String id,
            @RequestHeader("X-Task-Lease") String token,
            @RequestParam MultipartFile file)
            throws IOException {
        var r = stages.workerStage(id, token);
        if (file.isEmpty() || file.getSize() > 128L * 1024 * 1024) throw Values.bad("动作模型大小超出范围");
        stages.complete(r, file.getBytes());
    }

    @PostMapping("/{id}/fail")
    public void fail(
            @PathVariable String id,
            @RequestHeader("X-Task-Lease") String token,
            @RequestBody Failure failure) {
        var r = stages.workerStage(id, token);
        stages.problem(r, "MOTION_" + failure.errorCode(), false);
    }
}
