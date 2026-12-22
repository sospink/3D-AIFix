package com.reform.platform.modules.archive.controller;

import com.reform.platform.common.Api;
import com.reform.platform.modules.archive.service.ArchiveExportService;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.file.Files;
import java.security.Principal;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class ArchiveExportController {
    private final ArchiveExportService exports;

    public ArchiveExportController(ArchiveExportService exports) {
        this.exports = exports;
    }

    @GetMapping("/api/v1/archives/{id}/export-info")
    public Object info(@PathVariable String id, Principal user) {
        return Api.data(exports.info(id, user.getName()));
    }

    @GetMapping("/api/v1/archives/{id}/export")
    public void download(@PathVariable String id, Principal user, HttpServletResponse response)
            throws IOException {
        // Fully validate before response headers: a bad/missing object returns JSON error, never a
        // partial success ZIP.
        try (var bundle = exports.build(id, user.getName())) {
            response.setContentType("application/zip");
            response.setHeader(
                    HttpHeaders.CONTENT_DISPOSITION,
                    ContentDisposition.attachment()
                            .filename("reform-archive-" + id + ".zip")
                            .build()
                            .toString());
            response.setHeader("X-Content-Type-Options", "nosniff");
            response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
            response.setContentLengthLong(Files.size(bundle.path()));
            Files.copy(bundle.path(), response.getOutputStream());
        }
    }
}
