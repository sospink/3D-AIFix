package com.reform.platform.modules.upload.controller;

import com.reform.platform.common.Api;
import com.reform.platform.modules.upload.service.UploadSessionService;
import com.reform.platform.modules.upload.vo.UploadSessionView;
import java.security.Principal;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/v1/upload-sessions")
public class UploadSessionController {
    private final UploadSessionService uploads;

    public UploadSessionController(UploadSessionService uploads) {
        this.uploads = uploads;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public Object create(@RequestBody Map<String, Object> input, Principal user) {
        return Api.data(UploadSessionView.from(uploads.create(input, user.getName())));
    }

    @GetMapping
    public Object list(
            @RequestParam String projectId,
            @RequestParam(required = false) String status,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "12") int size,
            Principal user) {
        return Api.data(
                uploads.list(
                        projectId, status == null ? "ALL" : status, page, size, user.getName()));
    }

    @GetMapping("/{id}")
    public Object get(@PathVariable String id, Principal user) {
        return Api.data(UploadSessionView.from(uploads.get(id, user.getName())));
    }

    @PutMapping(value = "/{id}/chunks/{index}", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public Object chunk(
            @PathVariable String id,
            @PathVariable int index,
            @RequestParam String sha256,
            @RequestParam MultipartFile file,
            Principal user) {
        return Api.data(
                UploadSessionView.from(uploads.chunk(id, index, sha256, file, user.getName())));
    }

    @PostMapping("/{id}/complete")
    public Object complete(@PathVariable String id, Principal user) {
        return Api.data(uploads.complete(id, user.getName()));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void cancel(@PathVariable String id, Principal user) {
        uploads.cancel(id, user.getName());
    }
}
