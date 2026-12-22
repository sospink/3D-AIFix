package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.reform.platform.modules.task.service.TaskService;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.json.JsonMapper;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class PlatformIntegrationTest {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;
    @Autowired TaskService tasks;
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final String TOKEN = "Bearer test-worker-token-not-for-deployment-1234567890";

    @BeforeEach
    void clear() {
        TestFixtures.reset(db);
    }

    @Test
    void authenticationAndCsrfAreRequired() throws Exception {
        mvc.perform(get("/api/v1/projects")).andExpect(status().isUnauthorized());
        mvc.perform(
                        post("/api/v1/projects")
                                .with(user("admin"))
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"name\":\"test\"}"))
                .andExpect(status().isForbidden());
        mvc.perform(
                        post("/api/v1/auth/login")
                                .with(csrf())
                                .param("username", "admin")
                                .param("password", "test-admin-password-not-for-deployment"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.username").value("admin"));
    }

    @Test
    void projectsArePersistentAndOwnerScoped() throws Exception {
        String body =
                mvc.perform(
                                post("/api/v1/projects")
                                        .with(user("alice"))
                                        .with(csrf())
                                        .contentType(MediaType.APPLICATION_JSON)
                                        .content(
                                                "{\"name\":\"Actual project\",\"description\":\"Owner scoped\"}"))
                        .andExpect(status().isCreated())
                        .andReturn()
                        .getResponse()
                        .getContentAsString();
        String id = JSON.readTree(body).path("data").path("id").asText();
        mvc.perform(get("/api/v1/projects/" + id).with(user("alice"))).andExpect(status().isOk());
        mvc.perform(get("/api/v1/projects/" + id).with(user("bob")))
                .andExpect(status().isNotFound());
        assertEquals(1, db.queryForObject("SELECT COUNT(*) FROM projects", Integer.class));
    }

    @Test
    void taskLeaseCompletesOnlyOnceAndRejectsWrongToken() throws Exception {
        String id = tasks.create("alice", Map.of("reason", "test"));
        mvc.perform(
                        post("/internal/worker/tasks/claim")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        "{\"workerId\":\"test-worker\",\"capabilities\":[\"SYSTEM_PROBE\"]}"))
                .andExpect(status().isUnauthorized());
        String body =
                mvc.perform(
                                post("/internal/worker/tasks/claim")
                                        .header("Authorization", TOKEN)
                                        .contentType(MediaType.APPLICATION_JSON)
                                        .content(
                                                "{\"workerId\":\"test-worker\",\"capabilities\":[\"SYSTEM_PROBE\"]}"))
                        .andExpect(status().isOk())
                        .andReturn()
                        .getResponse()
                        .getContentAsString();
        String lease = JSON.readTree(body).path("data").path("leaseToken").asText();
        mvc.perform(
                        post("/internal/worker/tasks/" + id + "/complete")
                                .header("Authorization", TOKEN)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"leaseToken\":\"wrong\",\"result\":{}}"))
                .andExpect(status().isConflict());
        String completion =
                JSON.writeValueAsString(
                        Map.of("leaseToken", lease, "result", Map.of("kind", "SYSTEM_PROBE")));
        mvc.perform(
                        post("/internal/worker/tasks/" + id + "/complete")
                                .header("Authorization", TOKEN)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(completion))
                .andExpect(status().isOk());
        mvc.perform(
                        post("/internal/worker/tasks/" + id + "/complete")
                                .header("Authorization", TOKEN)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(completion))
                .andExpect(status().isConflict());
        assertEquals("COMPLETED", tasks.get(id, "alice").get("status"));
        mvc.perform(get("/api/v1/jobs/" + id).with(user("bob"))).andExpect(status().isNotFound());
    }

    @Test
    void cancelledAndExpiredLeasesCannotPublish() {
        String id = tasks.create("alice", Map.of());
        Map<String, Object> first = tasks.claim("one", java.util.List.of("SYSTEM_PROBE"));
        db.update(
                "UPDATE task_runs SET lease_until=? WHERE id=?",
                java.sql.Timestamp.from(java.time.Instant.now().minusSeconds(1)),
                id);
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () -> tasks.complete(id, first.get("leaseToken").toString(), Map.of()));
        tasks.recoverExpired();
        Map<String, Object> second = tasks.claim("two", java.util.List.of("SYSTEM_PROBE"));
        assertNotEquals(first.get("leaseToken"), second.get("leaseToken"));
        tasks.cancel(id, "alice");
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () -> tasks.complete(id, second.get("leaseToken").toString(), Map.of()));
    }

    @Test
    void repairTasksAreNotFakedByProbeFramework() throws Exception {
        mvc.perform(
                        post("/api/v1/jobs")
                                .with(user("alice"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"type\":\"REPAIR_MESH\",\"payload\":{}}"))
                .andExpect(status().isBadRequest());
    }
}
