package com.reform.platform.modules.vision.controller;

import com.reform.platform.common.Api;
import com.reform.platform.modules.vision.service.ReferenceVisionService;
import java.security.Principal;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
public class ReferenceVisionController {
    private final ReferenceVisionService vision;

    public ReferenceVisionController(ReferenceVisionService vision) {
        this.vision = vision;
    }

    @PostMapping("/assets/{asset}/versions/{version}/references/{reference}/vision-requests")
    @ResponseStatus(HttpStatus.CREATED)
    public Object create(
            @PathVariable String asset,
            @PathVariable String version,
            @PathVariable String reference,
            @RequestBody Map<String, Object> input,
            Principal user) {
        return Api.data(vision.create(asset, version, reference, input, user.getName()));
    }

    @GetMapping("/assets/{asset}/versions/{version}/references/{reference}/vision-requests")
    public Object listReference(
            @PathVariable String asset,
            @PathVariable String version,
            @PathVariable String reference,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "12") int size,
            Principal user) {
        return Api.data(vision.list(asset, version, reference, page, size, user.getName()));
    }

    @GetMapping("/assets/{asset}/versions/{version}/vision-requests")
    public Object listVersion(
            @PathVariable String asset,
            @PathVariable String version,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "12") int size,
            Principal user) {
        return Api.data(vision.list(asset, version, null, page, size, user.getName()));
    }

    @GetMapping("/vision-requests/{id}")
    public Object get(@PathVariable String id, Principal user) {
        return Api.data(vision.get(id, user.getName()));
    }

    @PostMapping("/vision-requests/{id}/apply")
    public Object apply(
            @PathVariable String id, @RequestBody Map<String, Object> input, Principal user) {
        return Api.data(vision.apply(id, input, user.getName()));
    }
}
