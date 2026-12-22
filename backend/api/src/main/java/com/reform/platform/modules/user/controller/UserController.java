package com.reform.platform.modules.user.controller;

import com.reform.platform.common.Api;
import com.reform.platform.common.response.ApiResponse;
import com.reform.platform.modules.user.dto.UserRequests;
import com.reform.platform.modules.user.service.UserService;
import com.reform.platform.modules.user.vo.UserPage;
import com.reform.platform.modules.user.vo.UserView;
import jakarta.validation.Valid;
import java.security.Principal;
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
@RequestMapping("/api/v1/users")
public class UserController {
    private final UserService users;

    public UserController(UserService users) {
        this.users = users;
    }

    @GetMapping
    public ApiResponse<UserPage> list(
            Principal actor,
            @RequestParam(defaultValue = "") String q,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(required = false) Boolean enabled,
            @RequestParam(required = false) String role) {
        return Api.data(users.list(actor.getName(), q, page, size, enabled, role));
    }

    @GetMapping("/{username}")
    public ApiResponse<UserView> detail(@PathVariable String username, Principal actor) {
        return Api.data(users.detail(username, actor.getName()));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public ApiResponse<UserView> create(
            @Valid @RequestBody UserRequests.Create input, Principal actor) {
        return Api.data(users.create(input, actor.getName()));
    }

    @PatchMapping("/{username}")
    public ApiResponse<UserView> update(
            @PathVariable String username,
            @Valid @RequestBody UserRequests.Update input,
            Principal actor) {
        return Api.data(users.update(username, input, actor.getName()));
    }

    @DeleteMapping("/{username}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable String username, Principal actor) {
        users.delete(username, actor.getName());
    }

    @PostMapping("/{username}/reset-password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void reset(
            @PathVariable String username,
            @Valid @RequestBody UserRequests.ResetPassword input,
            Principal actor) {
        users.resetPassword(username, input.password(), actor.getName());
    }
}
