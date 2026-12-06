package com.reform.platform.modules.auth.controller;

import com.reform.platform.common.Api;
import com.reform.platform.common.response.ApiResponse;
import com.reform.platform.modules.auth.service.AuthenticationService;
import com.reform.platform.modules.auth.vo.CsrfView;
import com.reform.platform.modules.auth.vo.SessionView;
import com.reform.platform.modules.user.dto.UserRequests;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.security.Principal;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {
    private final AuthenticationService authentication;

    public AuthController(AuthenticationService authentication) {
        this.authentication = authentication;
    }

    @GetMapping("/csrf")
    public ApiResponse<CsrfView> csrf(CsrfToken token) {
        return Api.data(new CsrfView(token.getHeaderName(), token.getToken()));
    }

    @GetMapping("/session")
    public ApiResponse<SessionView> session(Principal user) {
        return Api.data(authentication.session(user == null ? null : user.getName()));
    }

    @PostMapping("/password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void password(
            @Valid @RequestBody UserRequests.ChangePassword input,
            Principal user,
            HttpServletRequest request) {
        authentication.changePassword(user.getName(), input.currentPassword(), input.newPassword());
        // Spring Session deletes in its own transaction after business locks have been released.
        var session = request.getSession(false);
        if (session != null) {
            session.invalidate();
        }
        SecurityContextHolder.clearContext();
    }
}
