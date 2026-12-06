package com.reform.platform.config;

import com.reform.platform.common.Api;
import com.reform.platform.modules.auth.service.AuthenticationService;
import com.reform.platform.modules.auth.service.LoginAttempts;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.intercept.AuthorizationFilter;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.json.JsonMapper;

@Configuration
public class SecurityConfig {
    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Bean
    PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder(12);
    }

    static void json(HttpServletResponse response, int code, Object body) throws IOException {
        response.setStatus(code);
        response.setContentType("application/json;charset=UTF-8");
        response.getWriter().write(JSON.writeValueAsString(body));
    }

    @Bean
    @Order(1)
    SecurityFilterChain workers(
            HttpSecurity http,
            @Value("${app.worker-token}") String token,
            @Value("${app.harness-token:}") String harnessToken,
            @Value("${app.harness-enabled:false}") boolean harnessEnabled)
            throws Exception {
        if (token.length() < 32)
            throw new IllegalStateException("WORKER_TOKEN must contain at least 32 characters");
        if (harnessEnabled && (harnessToken.length() < 32 || harnessToken.equals(token)))
            throw new IllegalStateException(
                    "Configure a separate HARNESS_TOKEN with at least 32 characters");
        return http.securityMatcher("/internal/**")
                .csrf(csrf -> csrf.disable())
                .sessionManagement(
                        session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .addFilterBefore(
                        new OncePerRequestFilter() {
                            @Override
                            protected void doFilterInternal(
                                    HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain chain)
                                    throws ServletException, IOException {
                                String supplied = request.getHeader("Authorization");
                                boolean harness =
                                        request.getRequestURI().startsWith("/internal/harness/");
                                String expected = harness ? harnessToken : token;
                                if ((harness && !harnessEnabled)
                                        || expected.length() < 32
                                        || supplied == null
                                        || !MessageDigest.isEqual(
                                                ("Bearer " + expected)
                                                        .getBytes(StandardCharsets.UTF_8),
                                                supplied.getBytes(StandardCharsets.UTF_8))) {
                                    json(
                                            response,
                                            401,
                                            Api.error(
                                                    "WORKER_UNAUTHORIZED",
                                                    "Worker authentication required"));
                                    return;
                                }
                                var context = SecurityContextHolder.createEmptyContext();
                                context.setAuthentication(
                                        new UsernamePasswordAuthenticationToken(
                                                harness ? "harness" : "worker",
                                                null,
                                                List.of(
                                                        new SimpleGrantedAuthority(
                                                                harness
                                                                        ? "ROLE_HARNESS"
                                                                        : "ROLE_WORKER"))));
                                SecurityContextHolder.setContext(context);
                                chain.doFilter(request, response);
                            }
                        },
                        UsernamePasswordAuthenticationFilter.class)
                .authorizeHttpRequests(
                        auth ->
                                auth.requestMatchers("/internal/harness/**")
                                        .hasRole("HARNESS")
                                        .anyRequest()
                                        .hasRole("WORKER"))
                .build();
    }

    @Bean
    @Order(2)
    SecurityFilterChain web(
            HttpSecurity http, AuthenticationService accounts, LoginAttempts attempts)
            throws Exception {
        return http.authorizeHttpRequests(
                        auth ->
                                auth.requestMatchers(
                                                "/actuator/health/**",
                                                "/api/v1/system/status",
                                                "/api/v1/auth/csrf",
                                                "/api/v1/auth/session",
                                                "/api/v1/auth/login")
                                        .permitAll()
                                        .anyRequest()
                                        .authenticated())
                .addFilterBefore(
                        new OncePerRequestFilter() {
                            @Override
                            protected void doFilterInternal(
                                    HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain chain)
                                    throws ServletException, IOException {
                                if (request.getMethod().equals("POST")
                                        && request.getRequestURI()
                                                .equals(
                                                        request.getContextPath()
                                                                + "/api/v1/auth/login")
                                        && !attempts.allowed(LoginAttempts.key(request))) {
                                    json(
                                            response,
                                            429,
                                            Api.error("LOGIN_RATE_LIMIT", "登录失败次数过多，请稍后重试"));
                                    return;
                                }
                                chain.doFilter(request, response);
                            }
                        },
                        UsernamePasswordAuthenticationFilter.class)
                .addFilterBefore(
                        new OncePerRequestFilter() {
                            @Override
                            protected void doFilterInternal(
                                    HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain chain)
                                    throws ServletException, IOException {
                                var auth = SecurityContextHolder.getContext().getAuthentication();
                                if (auth != null
                                        && auth.isAuthenticated()
                                        && !(auth
                                                instanceof
                                                org.springframework.security.authentication
                                                        .AnonymousAuthenticationToken)) {
                                    var account = accounts.activeAccount(auth.getName());
                                    if (account == null) {
                                        SecurityContextHolder.clearContext();
                                        var session = request.getSession(false);
                                        if (session != null) session.invalidate();
                                        json(
                                                response,
                                                401,
                                                Api.error("ACCOUNT_UNAVAILABLE", "账号已停用或不存在"));
                                        return;
                                    }
                                    var refreshed =
                                            new UsernamePasswordAuthenticationToken(
                                                    auth.getPrincipal(),
                                                    auth.getCredentials(),
                                                    List.of(
                                                            new SimpleGrantedAuthority(
                                                                    "ROLE_"
                                                                            + account
                                                                                    .getRoleName())));
                                    refreshed.setDetails(auth.getDetails());
                                    SecurityContextHolder.getContext().setAuthentication(refreshed);
                                }
                                chain.doFilter(request, response);
                            }
                        },
                        AuthorizationFilter.class)
                .formLogin(
                        form ->
                                form.loginProcessingUrl("/api/v1/auth/login")
                                        .successHandler(
                                                (request, response, authentication) -> {
                                                    attempts.success(LoginAttempts.key(request));
                                                    json(
                                                            response,
                                                            200,
                                                            Api.data(
                                                                    java.util.Map.of(
                                                                            "username",
                                                                            authentication
                                                                                    .getName())));
                                                })
                                        .failureHandler(
                                                (request, response, error) -> {
                                                    attempts.failed(LoginAttempts.key(request));
                                                    json(
                                                            response,
                                                            401,
                                                            Api.error(
                                                                    "INVALID_CREDENTIALS",
                                                                    "账号或密码错误"));
                                                }))
                .logout(
                        logout ->
                                logout.logoutUrl("/api/v1/auth/logout")
                                        .logoutSuccessHandler(
                                                (request, response, authentication) ->
                                                        response.setStatus(204)))
                .exceptionHandling(
                        errors ->
                                errors.authenticationEntryPoint(
                                                (request, response, error) ->
                                                        json(
                                                                response,
                                                                401,
                                                                Api.error(
                                                                        "UNAUTHENTICATED", "请先登录")))
                                        .accessDeniedHandler(
                                                (request, response, error) ->
                                                        json(
                                                                response,
                                                                403,
                                                                Api.error(
                                                                        "FORBIDDEN",
                                                                        "请求无权限或安全校验失败"))))
                .build();
    }
}
