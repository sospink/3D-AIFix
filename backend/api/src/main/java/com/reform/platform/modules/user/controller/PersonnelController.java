package com.reform.platform.modules.user.controller;

import com.reform.platform.common.Api;
import com.reform.platform.common.response.ApiResponse;
import com.reform.platform.modules.user.dto.PersonnelRequests;
import com.reform.platform.modules.user.service.PersonnelService;
import com.reform.platform.modules.user.vo.PersonnelView;
import com.reform.platform.modules.user.vo.UserView;
import jakarta.validation.Valid;
import java.security.Principal;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/personnel")
public class PersonnelController {
    private final PersonnelService personnel;

    public PersonnelController(PersonnelService personnel) {
        this.personnel = personnel;
    }

    @GetMapping
    public ApiResponse<PersonnelView.Page> list(
            Principal actor,
            @RequestParam(defaultValue = "") String q,
            @RequestParam(required = false) String projectId,
            @RequestParam(required = false) String role,
            @RequestParam(required = false) Boolean enabled,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size) {
        return Api.data(personnel.list(actor.getName(), q, projectId, role, enabled, page, size));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public ApiResponse<UserView> create(
            @Valid @RequestBody PersonnelRequests.Create input, Principal actor) {
        return Api.data(personnel.create(input, actor.getName()));
    }

    @PutMapping("/{username}/projects")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void grants(
            @PathVariable String username,
            @Valid @RequestBody PersonnelRequests.Grants input,
            Principal actor) {
        personnel.updateGrants(username, input, actor.getName());
    }

    @GetMapping("/{username}/projects")
    public ApiResponse<PersonnelService.GrantPage> grantPage(
            @PathVariable String username,
            @RequestParam(defaultValue = "") String q,
            @RequestParam(defaultValue = "false") boolean assigned,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "8") int size,
            Principal actor) {
        return Api.data(personnel.grantPage(username, actor.getName(), q, assigned, page, size));
    }

    @PutMapping("/{username}/project-changes")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void changeGrants(
            @PathVariable String username,
            @Valid @RequestBody PersonnelRequests.Changes input,
            Principal actor) {
        personnel.updateGrantPages(username, input, actor.getName());
    }
}
