package com.reform.platform.modules.project.controller;

import com.reform.platform.common.Api;
import com.reform.platform.common.response.ApiResponse;
import com.reform.platform.modules.project.dto.ProjectRequests;
import com.reform.platform.modules.project.service.ProjectService;
import com.reform.platform.modules.project.vo.MemberView;
import com.reform.platform.modules.project.vo.ProjectView;
import jakarta.validation.Valid;
import java.security.Principal;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/projects")
public class ProjectController {
    @GetMapping("/page")
    public ApiResponse<ProjectService.ProjectPage> page(
            @RequestParam(defaultValue = "") String q,
            @RequestParam(defaultValue = "ALL") String status,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "12") int size,
            Principal user) {
        return Api.data(projects.page(user.getName(), q, status, page, size));
    }

    private final ProjectService projects;

    public ProjectController(ProjectService projects) {
        this.projects = projects;
    }

    @GetMapping
    public ApiResponse<List<ProjectView>> list(
            Principal user,
            @RequestParam(defaultValue = "") String q,
            @RequestParam(defaultValue = "ALL") String status) {
        return Api.data(projects.list(user.getName(), q, status));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public ApiResponse<ProjectView> create(
            @Valid @RequestBody ProjectRequests.Create input, Principal user) {
        return Api.data(projects.create(input, user.getName()));
    }

    @GetMapping("/{id}")
    public ApiResponse<ProjectView> getOne(@PathVariable String id, Principal user) {
        return Api.data(projects.get(id, user.getName()));
    }

    @PatchMapping("/{id}")
    public ApiResponse<ProjectView> update(
            @PathVariable String id,
            @Valid @RequestBody ProjectRequests.Update input,
            Principal user) {
        return Api.data(projects.update(id, input, user.getName()));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable String id, Principal user) {
        projects.delete(id, user.getName());
    }

    @PostMapping("/{id}/archive")
    public ApiResponse<ProjectView> archive(
            @PathVariable String id,
            @Valid @RequestBody ProjectRequests.Archive input,
            Principal user) {
        return Api.data(projects.archive(id, input, user.getName()));
    }

    @PostMapping("/{id}/restore")
    public ApiResponse<ProjectView> restore(
            @PathVariable String id,
            @Valid @RequestBody ProjectRequests.Restore input,
            Principal user) {
        return Api.data(projects.restore(id, input, user.getName()));
    }

    @GetMapping("/{id}/members")
    public ApiResponse<List<MemberView>> members(@PathVariable String id, Principal user) {
        return Api.data(projects.members(id, user.getName()));
    }

    @PutMapping("/{id}/members/{username}")
    public ApiResponse<List<MemberView>> member(
            @PathVariable String id,
            @PathVariable String username,
            @Valid @RequestBody ProjectRequests.Member input,
            Principal user) {
        return Api.data(projects.setMember(id, username, input.role(), user.getName()));
    }

    @DeleteMapping("/{id}/members/{username}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void remove(@PathVariable String id, @PathVariable String username, Principal user) {
        projects.removeMember(id, username, user.getName());
    }
}
