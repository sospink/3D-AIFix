package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.reform.platform.common.Values;
import com.reform.platform.modules.auth.service.Access;
import com.reform.platform.modules.console.service.HarnessConsoleService;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class HarnessConsoleIntegrationTest {
    private static final AtomicInteger HEALTH_CALLS = new AtomicInteger();
    private static volatile String healthBody;
    private static volatile int healthStatus = 200;
    private static final HttpServer HEALTH = startHealth();

    private static HttpServer startHealth() {
        try {
            HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            server.createContext(
                    "/_health",
                    exchange -> {
                        HEALTH_CALLS.incrementAndGet();
                        assertNull(exchange.getRequestHeaders().getFirst("Authorization"));
                        assertNull(exchange.getRequestHeaders().getFirst("Cookie"));
                        byte[] body = healthBody.getBytes(StandardCharsets.UTF_8);
                        exchange.getResponseHeaders().set("Content-Type", "application/json");
                        exchange.sendResponseHeaders(healthStatus, body.length);
                        try (var output = exchange.getResponseBody()) {
                            output.write(body);
                        }
                    });
            server.start();
            return server;
        } catch (Exception error) {
            throw new IllegalStateException(error);
        }
    }

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        registry.add("app.console.enabled", () -> true);
        registry.add(
                "app.console.gateway-url",
                () -> "http://127.0.0.1:" + HEALTH.getAddress().getPort());
    }

    @AfterAll
    static void stop() {
        HEALTH.stop(0);
    }

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;
    @Autowired Access access;

    @BeforeEach
    void setup() {
        TestFixtures.reset(db);
        HEALTH_CALLS.set(0);
        healthStatus = 200;
        healthBody =
                Values.encode(
                        Map.of(
                                "ready",
                                true,
                                "profile",
                                "reform-console",
                                "nativeUi",
                                true,
                                "authentication",
                                "java-session",
                                "toolsRestricted",
                                true));
        db.update(
                "INSERT INTO projects(id,owner_username,name,description,created_at) VALUES('console-project','alice','Console context','',CURRENT_TIMESTAMP)");
        db.update(
                "INSERT INTO project_members(project_id,username,member_role) VALUES('console-project','viewer','VIEWER')");
    }

    @Test
    void currentAdminAndExistingProjectAreRequiredOnEveryAuthorizationRequest() throws Exception {
        mvc.perform(get("/api/v1/agent/console/authorize?projectId=console-project"))
                .andExpect(status().isUnauthorized());
        mvc.perform(
                        get("/api/v1/agent/console/authorize?projectId=console-project")
                                .with(user("viewer")))
                .andExpect(status().isForbidden());
        mvc.perform(
                        get("/api/v1/agent/console/authorize?projectId=console-project")
                                .with(user("admin")))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.data.username").value("admin"))
                .andExpect(jsonPath("$.data.role").value("ADMIN"))
                .andExpect(jsonPath("$.data.scope").value("GLOBAL_ADMIN_DIAGNOSTICS"))
                .andExpect(jsonPath("$.data.readOnly").value(true))
                .andExpect(jsonPath("$.data.token").doesNotExist())
                .andExpect(jsonPath("$.data.apiKey").doesNotExist());
        mvc.perform(get("/api/v1/agent/console/authorize?projectId=missing").with(user("admin")))
                .andExpect(status().isNotFound());
        db.update("UPDATE app_users SET role_name='MEMBER' WHERE username='admin'");
        mvc.perform(
                        get("/api/v1/agent/console/authorize?projectId=console-project")
                                .with(user("admin").roles("ADMIN")))
                .andExpect(status().isForbidden());
        db.update("UPDATE app_users SET role_name='ADMIN',enabled=false WHERE username='admin'");
        mvc.perform(
                        get("/api/v1/agent/console/authorize?projectId=console-project")
                                .with(user("admin").roles("ADMIN")))
                .andExpect(status().isUnauthorized());
        assertEquals(
                0,
                HEALTH_CALLS.get(),
                "Authorization must not accidentally contact or relay native credentials");
    }

    @Test
    void statusAndAuditedLaunchUseOnlyTheFixedSameOriginEntry() throws Exception {
        mvc.perform(
                        get("/api/v1/agent/console/status?projectId=console-project")
                                .with(user("admin")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.available").value(true))
                .andExpect(jsonPath("$.data.entryUrl").value("/harness-native/console-project/"))
                .andExpect(jsonPath("$.data.readOnly").value(true));
        mvc.perform(
                        post("/api/v1/agent/console/launch")
                                .with(user("admin"))
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"projectId\":\"console-project\"}"))
                .andExpect(status().isForbidden());
        mvc.perform(
                        post("/api/v1/agent/console/launch")
                                .with(user("viewer"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"projectId\":\"console-project\"}"))
                .andExpect(status().isForbidden());
        String response =
                mvc.perform(
                                post("/api/v1/agent/console/launch")
                                        .with(user("admin"))
                                        .with(csrf())
                                        .contentType(MediaType.APPLICATION_JSON)
                                        .content(
                                                "{\"projectId\":\"console-project\",\"url\":\"https://untrusted.invalid/?token=not-accepted\"}"))
                        .andExpect(status().isOk())
                        .andExpect(header().string("Cache-Control", "no-store"))
                        .andExpect(
                                jsonPath("$.data.entryUrl")
                                        .value("/harness-native/console-project/"))
                        .andReturn()
                        .getResponse()
                        .getContentAsString();
        assertFalse(response.contains("token"));
        assertFalse(response.contains("untrusted"));
        assertFalse(response.contains("8091"));
        assertFalse(response.contains("3081"));
        assertEquals(
                1,
                db.queryForObject(
                        "SELECT COUNT(*) FROM audit_events WHERE action_name='AGENT_CONSOLE_OPENED' AND resource_id='console-project' AND actor='admin'",
                        Integer.class));
        mvc.perform(get("/api/v1/agent/console/status?projectId=..%2Fother").with(user("admin")))
                .andExpect(status().isBadRequest());
    }

    @Test
    void unavailableOrWrongNativeProfileFailsClosed() throws Exception {
        healthBody =
                Values.encode(
                        Map.of(
                                "ready",
                                true,
                                "profile",
                                "web",
                                "nativeUi",
                                true,
                                "authentication",
                                "java-session",
                                "toolsRestricted",
                                false));
        mvc.perform(
                        get("/api/v1/agent/console/status?projectId=console-project")
                                .with(user("admin")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.available").value(false))
                .andExpect(jsonPath("$.data.reason").value("UNEXPECTED_PROFILE"));
        mvc.perform(
                        post("/api/v1/agent/console/launch")
                                .with(user("admin"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"projectId\":\"console-project\"}"))
                .andExpect(status().isServiceUnavailable());
        healthStatus = 503;
        mvc.perform(
                        get("/api/v1/agent/console/status?projectId=console-project")
                                .with(user("admin")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.available").value(false));
        assertEquals(
                0,
                db.queryForObject(
                        "SELECT COUNT(*) FROM audit_events WHERE action_name='AGENT_CONSOLE_OPENED'",
                        Integer.class));
    }

    @Test
    void oversizedHealthAndDisabledFeatureCannotGrantAccess() throws Exception {
        healthBody = "x".repeat(9000);
        mvc.perform(
                        get("/api/v1/agent/console/status?projectId=console-project")
                                .with(user("admin")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.available").value(false));
        HarnessConsoleService disabled =
                new HarnessConsoleService(
                        access, false, "http://127.0.0.1:" + HEALTH.getAddress().getPort());
        try {
            assertEquals(false, disabled.status("admin", "console-project").get("available"));
            assertThrows(
                    org.springframework.web.server.ResponseStatusException.class,
                    () -> disabled.authorize("admin", "console-project"));
            assertThrows(
                    org.springframework.web.server.ResponseStatusException.class,
                    () -> disabled.launch("admin", "console-project"));
        } finally {
            disabled.close();
        }
        db.update("UPDATE projects SET deleted=true WHERE id='console-project'");
        mvc.perform(
                        get("/api/v1/agent/console/authorize?projectId=console-project")
                                .with(user("admin")))
                .andExpect(status().isNotFound());
    }

    @Test
    void gatewayConfigurationRejectsExternalOrUserCredentialUrls() {
        for (String url :
                new String[] {
                    "https://example.com",
                    "http://example.com:8091",
                    "http://127.0.0.1:8091/other",
                    "http://secret@127.0.0.1:8091",
                    "http://127.0.0.1:8091/?url=elsewhere"
                })
            assertThrows(
                    IllegalArgumentException.class,
                    () -> new HarnessConsoleService(access, true, url));
    }
}
