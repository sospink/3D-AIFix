package com.reform.platform.modules.exhibit.controller;

import com.reform.platform.common.*;
import com.reform.platform.common.response.ApiResponse;
import com.reform.platform.modules.exhibit.domain.ExhibitPayload;
import com.reform.platform.modules.exhibit.dto.ExhibitCommands.*;
import com.reform.platform.modules.exhibit.service.ExhibitService;
import com.reform.platform.modules.exhibit.vo.ExhibitVersionView;
import jakarta.validation.Valid;
import java.io.IOException;
import java.security.Principal;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/v1")
public class ExhibitController {
    private final ExhibitService exhibits;

    public ExhibitController(ExhibitService exhibits) {
        this.exhibits = exhibits;
    }

    @GetMapping("/projects/{project}/exhibits/lookup")
    public ApiResponse<ExhibitService.Lookup> lookup(
            @PathVariable String project, @RequestParam String versionId, Principal user) {
        return Api.data(exhibits.lookup(project, versionId, user.getName()));
    }

    @GetMapping("/archives/{archive}/exhibits")
    public ApiResponse<ExhibitService.Catalogue> list(
            @PathVariable String archive,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "8") int size,
            Principal user) {
        return Api.data(exhibits.list(archive, user.getName(), page, size));
    }

    @PostMapping("/archives/{archive}/exhibits")
    public ApiResponse<ExhibitVersionView> create(@PathVariable String archive, Principal user) {
        return Api.data(exhibits.create(archive, user.getName()));
    }

    @PutMapping("/exhibits/{id}")
    public ApiResponse<ExhibitVersionView> edit(
            @PathVariable String id, @Valid @RequestBody Edit change, Principal user) {
        return Api.data(exhibits.edit(id, user.getName(), change));
    }

    @PostMapping("/exhibits/{id}/publish")
    public ApiResponse<ExhibitService.Catalogue> publish(
            @PathVariable String id, @Valid @RequestBody Release body, Principal user) {
        return Api.data(exhibits.release(id, user.getName(), body, false));
    }

    @PostMapping("/exhibits/{id}/restore")
    public ApiResponse<ExhibitService.Catalogue> restore(
            @PathVariable String id, @Valid @RequestBody Release body, Principal user) {
        return Api.data(exhibits.release(id, user.getName(), body, true));
    }

    @PostMapping(value = "/exhibits/{id}/files", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ApiResponse<ExhibitVersionView> upload(
            @PathVariable String id,
            @RequestParam int revision,
            @RequestParam String kind,
            @RequestPart MultipartFile file,
            Principal actor)
            throws IOException {
        if (file.isEmpty() || file.getSize() > ExhibitPayload.limit(kind))
            throw Values.bad("文件大小不符合展示要求");
        exhibits.authorizeDraft(id, actor.getName(), revision);
        return Api.data(
                exhibits.attachGenerated(id, actor.getName(), revision, kind, file.getBytes()));
    }

    @GetMapping("/exhibits/{id}/files/{file}/content")
    public ResponseEntity<org.springframework.core.io.InputStreamResource> content(
            @PathVariable String id, @PathVariable String file, Principal user) {
        var result = exhibits.download(id, file, user.getName());
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .contentType(MediaType.parseMediaType(result.type()))
                .header("X-Content-Type-Options", "nosniff")
                .contentLength(result.size())
                .body(new org.springframework.core.io.InputStreamResource(result.stream()));
    }
}
