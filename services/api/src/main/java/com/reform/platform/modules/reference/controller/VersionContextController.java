package com.reform.platform.modules.reference.controller;

import static com.reform.platform.modules.reference.dto.VersionContextRequests.revision;
import static com.reform.platform.modules.reference.dto.VersionContextRequests.revisionParameter;

import com.reform.platform.common.Api;
import com.reform.platform.modules.reference.dto.VersionContextRequests.Edit;
import com.reform.platform.modules.reference.dto.VersionContextRequests.Reference;
import com.reform.platform.modules.reference.dto.VersionContextRequests.Selection;
import com.reform.platform.modules.reference.service.VersionContextService;
import jakarta.validation.Valid;
import java.nio.charset.StandardCharsets;
import java.security.Principal;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/v1/assets/{assetId}/versions/{versionId}")
public class VersionContextController {
    private final VersionContextService contexts;

    public VersionContextController(VersionContextService contexts) {
        this.contexts = contexts;
    }

    @GetMapping("/context")
    public Object get(
            @PathVariable String assetId, @PathVariable String versionId, Principal user) {
        return Api.data(contexts.bundle(assetId, versionId, user.getName()));
    }

    @PutMapping("/context")
    public Object put(
            @PathVariable String assetId,
            @PathVariable String versionId,
            @Valid @RequestBody Selection input,
            Principal user) {
        return Api.data(
                contexts.update(
                        assetId,
                        versionId,
                        revision(input.revision()),
                        input.selections(),
                        input.protectionNote(),
                        user.getName()));
    }

    @PostMapping(value = "/references", consumes = MediaType.APPLICATION_JSON_VALUE)
    public Object reference(
            @PathVariable String assetId,
            @PathVariable String versionId,
            @Valid @RequestBody Reference input,
            Principal user) {
        return Api.data(
                contexts.create(
                        assetId,
                        versionId,
                        revision(input.revision()),
                        input.kind(),
                        input.title(),
                        input.description(),
                        input.dimensions(),
                        user.getName()));
    }

    @PostMapping(value = "/references", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public Object image(
            @PathVariable String assetId,
            @PathVariable String versionId,
            @RequestParam String revision,
            @RequestParam String title,
            @RequestParam(defaultValue = "") String description,
            @RequestParam MultipartFile file,
            Principal user) {
        return Api.data(
                contexts.image(
                        assetId,
                        versionId,
                        revisionParameter(revision),
                        title,
                        description,
                        file,
                        user.getName()));
    }

    @PatchMapping("/references/{id}")
    public Object edit(
            @PathVariable String assetId,
            @PathVariable String versionId,
            @PathVariable String id,
            @Valid @RequestBody Edit input,
            Principal user) {
        return Api.data(
                contexts.edit(
                        assetId,
                        versionId,
                        id,
                        revision(input.revision()),
                        input.title(),
                        input.description(),
                        input.dimensions(),
                        user.getName()));
    }

    @DeleteMapping("/references/{id}")
    public Object delete(
            @PathVariable String assetId,
            @PathVariable String versionId,
            @PathVariable String id,
            @RequestParam String revision,
            Principal user) {
        return Api.data(
                contexts.delete(
                        assetId, versionId, id, revisionParameter(revision), user.getName()));
    }

    @GetMapping("/references/{id}/content")
    public ResponseEntity<byte[]> content(
            @PathVariable String assetId,
            @PathVariable String versionId,
            @PathVariable String id,
            @RequestParam(defaultValue = "false") boolean download,
            Principal user) {
        var image = contexts.content(assetId, versionId, id, user.getName());
        var disposition =
                (download ? ContentDisposition.attachment() : ContentDisposition.inline())
                        .filename(image.name(), StandardCharsets.UTF_8)
                        .build();
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(image.mimeType()))
                .cacheControl(CacheControl.noStore())
                .header(HttpHeaders.CONTENT_DISPOSITION, disposition.toString())
                .header("X-Content-Type-Options", "nosniff")
                .body(image.bytes());
    }
}
