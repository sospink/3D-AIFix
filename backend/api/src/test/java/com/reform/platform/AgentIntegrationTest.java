package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.reform.platform.modules.task.service.TaskService;
import java.util.List;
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
class AgentIntegrationTest {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;
    @Autowired TaskService tasks;
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final String HARNESS = "Bearer test-harness-token-not-for-deployment-1234567890";
    private static final String WORKER = "Bearer test-worker-token-not-for-deployment-1234567890";
    private static final String HELLO =
            "{\"workerId\":\"planner\",\"capabilities\":[\"AGENT_PLAN\"]}";

    @BeforeEach
    void setup() {
        TestFixtures.reset(db);
        db.update(
                "INSERT INTO projects(id,owner_username,name,description,created_at) VALUES('project-1','alice','test','',CURRENT_TIMESTAMP)");
    }

    private Map<String, Object> input() {
        return Map.of(
                "projectId",
                "project-1",
                "assetVersionId",
                "scan-v2",
                "goal",
                "补侧壁",
                "analysisSummary",
                "用户描述：圆柱侧壁有缺损");
    }

    private Map<String, Object> result(String version) {
        return Map.of(
                "kind",
                "AGENT_PLAN",
                "status",
                "DRAFT_REQUIRES_REVIEW",
                "evidenceSource",
                "USER_PROVIDED_SUMMARY",
                "model",
                "test-route",
                "harnessVersion",
                "0.2.3a3",
                "observedToolNames",
                List.of("get_asset_analysis", "get_repair_methods"),
                "draft",
                Map.of(
                        "assetVersionId",
                        version,
                        "strategy",
                        "manual_review",
                        "assumptions",
                        List.of("需要验证输入几何"),
                        "requiresHumanConfirmation",
                        true,
                        "usesGPU",
                        false,
                        "candidateCount",
                        1,
                        "rationale",
                        "先验证摘要"));
    }

    @Test
    void planningSubmissionRequiresSessionCsrfAndOwnedProject() throws Exception {
        String body = JSON.writeValueAsString(input());
        mvc.perform(
                        post("/api/v1/agent/plans")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(body))
                .andExpect(status().isForbidden());
        mvc.perform(
                        post("/api/v1/agent/plans")
                                .with(user("alice"))
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(body))
                .andExpect(status().isForbidden());
        mvc.perform(
                        post("/api/v1/agent/plans")
                                .with(user("bob"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(body))
                .andExpect(status().isNotFound());
        mvc.perform(
                        post("/api/v1/agent/plans")
                                .with(user("alice"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(body))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.evidenceSource").value("USER_PROVIDED_SUMMARY"));
    }

    @Test
    void runnerTokensAndTaskTypesStaySeparate() throws Exception {
        String id = tasks.createPlan("alice", input());
        mvc.perform(
                        post("/internal/harness/tasks/claim")
                                .header("Authorization", WORKER)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(HELLO))
                .andExpect(status().isUnauthorized());
        mvc.perform(
                        post("/internal/worker/tasks/claim")
                                .header("Authorization", HARNESS)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(HELLO))
                .andExpect(status().isUnauthorized());
        assertNull(tasks.claim("cpu", List.of("SYSTEM_PROBE", "AGENT_PLAN")));
        var task = tasks.claimPlan("planner");
        String token = task.get("leaseToken").toString();
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () -> tasks.complete(id, token, result("scan-v2")));
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () -> tasks.completePlan(id, token, result("other-version")));
        tasks.completePlan(id, token, result("scan-v2"));
        assertEquals("COMPLETED", tasks.get(id, "alice").get("status"));
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () -> tasks.completePlan(id, token, result("scan-v2")));
        mvc.perform(get("/api/v1/jobs/" + id).with(user("bob"))).andExpect(status().isNotFound());
    }

    @Test
    void invalidOrCancelledPlansCannotPublishAndPaidTasksDoNotRetry() {
        String id = tasks.createPlan("alice", input());
        var first = tasks.claimPlan("planner");
        var result = new java.util.HashMap<>(result("scan-v2"));
        Map<String, Object> draft = new java.util.HashMap<>();
        ((Map<?, ?>) result.get("draft")).forEach((key, value) -> draft.put(key.toString(), value));
        draft.put("requiresHumanConfirmation", false);
        result.put("draft", draft);
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () -> tasks.completePlan(id, first.get("leaseToken").toString(), result));
        tasks.cancel(id, "alice");
        assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () ->
                        tasks.completePlan(
                                id, first.get("leaseToken").toString(), result("scan-v2")));
        db.update(
                "UPDATE task_runs SET lease_until=? WHERE id=?",
                java.sql.Timestamp.from(java.time.Instant.now().minusSeconds(1)),
                id);
        tasks.recoverExpired();
        assertEquals("CANCELLED", tasks.get(id, "alice").get("status"));
        String second = tasks.createPlan("alice", input());
        tasks.claimPlan("planner");
        db.update(
                "UPDATE task_runs SET lease_until=? WHERE id=?",
                java.sql.Timestamp.from(java.time.Instant.now().minusSeconds(1)),
                second);
        tasks.recoverExpired();
        assertEquals("FAILED", tasks.get(second, "alice").get("status"));
        assertNull(tasks.claimPlan("planner"));
    }
}
