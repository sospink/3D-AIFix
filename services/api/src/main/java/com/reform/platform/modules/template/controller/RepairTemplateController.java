package com.reform.platform.modules.template.controller;

import com.reform.platform.common.Api;
import com.reform.platform.modules.template.service.RepairTemplateService;
import com.reform.platform.modules.template.vo.RepairTemplateView;
import java.security.Principal;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/projects/{projectId}/repair-templates")
public class RepairTemplateController {
    private final RepairTemplateService templates;

    public RepairTemplateController(RepairTemplateService templates) {
        this.templates = templates;
    }

    @GetMapping
    public Object list(
            @PathVariable String projectId,
            @RequestParam(defaultValue = "") String q,
            @RequestParam(defaultValue = "") String enabled,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size,
            Principal user) {
        return Api.data(templates.list(projectId, user.getName(), q, enabled, page, size));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public Object create(
            @PathVariable String projectId,
            @RequestBody Map<String, Object> input,
            Principal user) {
        return Api.data(
                RepairTemplateView.from(templates.create(projectId, input, user.getName())));
    }

    @GetMapping("/{id}")
    public Object get(@PathVariable String projectId, @PathVariable String id, Principal user) {
        return Api.data(RepairTemplateView.from(templates.get(projectId, id, user.getName())));
    }

    @GetMapping("/{id}/revisions")
    public Object revisions(
            @PathVariable String projectId,
            @PathVariable String id,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size,
            Principal user) {
        return Api.data(templates.revisions(projectId, id, user.getName(), page, size));
    }

    @PatchMapping("/{id}")
    public Object update(
            @PathVariable String projectId,
            @PathVariable String id,
            @RequestBody Map<String, Object> input,
            Principal user) {
        return Api.data(
                RepairTemplateView.from(templates.update(projectId, id, input, user.getName())));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(
            @PathVariable String projectId,
            @PathVariable String id,
            @RequestParam String revision,
            Principal user) {
        templates.delete(
                projectId, id, RepairTemplateService.revisionParameter(revision), user.getName());
    }
}
