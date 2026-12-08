package com.reform.platform.common.http;

import com.reform.platform.modules.repair.service.WorkflowService;
import java.nio.charset.StandardCharsets;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;

/** Preserves the model-download HTTP contract for both public and executor endpoints. */
public final class ModelDownloadResponse {
    private ModelDownloadResponse() {}

    public static ResponseEntity<org.springframework.core.io.InputStreamResource> of(
            WorkflowService.Download file) {
        String contentType =
                switch (file.format()) {
                    case "glb" -> "model/gltf-binary";
                    case "json" -> "application/json";
                    default -> "application/octet-stream";
                };
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(contentType))
                .cacheControl(CacheControl.noStore())
                .header(
                        HttpHeaders.CONTENT_DISPOSITION,
                        ContentDisposition.attachment()
                                .filename(file.name(), StandardCharsets.UTF_8)
                                .build()
                                .toString())
                .header("X-Content-Type-Options", "nosniff")
                .contentLength(file.size())
                .body(new org.springframework.core.io.InputStreamResource(file.input()));
    }
}
