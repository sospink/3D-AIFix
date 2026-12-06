package com.reform.platform;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.reform.platform.modules.task.service.TaskService;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.json.JsonMapper;

/** Protects historical wire details that can easily change during a JDBC-to-MyBatis migration. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class TaskContractCompatibilityTest {
    @Autowired private MockMvc mvc;
    @Autowired private JdbcTemplate database;
    @Autowired private TaskService tasks;

    @BeforeEach
    void reset() {
        TestFixtures.reset(database);
    }

    @Test
    void nullableTaskColumnsKeepLegacySnakeAndCamelCaseKeys() throws Exception {
        String id = tasks.create("alice", Map.of("reason", "compatibility"));
        String response =
                mvc.perform(get("/api/v1/jobs/" + id).with(user("alice")))
                        .andExpect(status().isOk())
                        .andReturn()
                        .getResponse()
                        .getContentAsString();
        var data = JsonMapper.builder().build().readTree(response).path("data");

        assertEquals("SYSTEM_PROBE", data.path("task_type").asText());
        assertEquals("SYSTEM_PROBE", data.path("taskType").asText());
        assertTrue(data.has("project_id"));
        assertTrue(data.path("project_id").isNull());
        assertTrue(data.has("projectId"));
        assertTrue(data.path("projectId").isNull());
        assertTrue(data.has("result"));
        assertTrue(data.path("result").isNull());
        assertFalse(data.has("payload"));
    }

    @Test
    void unicodeBlankOptionalFiltersDoNotNarrowOwnerScopedResults() throws Exception {
        tasks.create("alice", Map.of());
        tasks.create("bob", Map.of());
        mvc.perform(
                        get("/api/v1/jobs")
                                .with(user("alice"))
                                .param("projectId", "\u2003")
                                .param("status", "\u2003"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(1))
                .andExpect(jsonPath("$.data.items[0].ownerUsername").value("alice"));
    }

    @Test
    void unknownTaskStateKeepsBusinessValidationError() throws Exception {
        mvc.perform(get("/api/v1/jobs").with(user("alice")).param("status", "NOT_A_STATE"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.message").value("未知任务状态"));
    }
}
