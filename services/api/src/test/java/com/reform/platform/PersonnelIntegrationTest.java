package com.reform.platform;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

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
class PersonnelIntegrationTest {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;
    private static final JsonMapper JSON = JsonMapper.builder().build();

    @BeforeEach
    void setup() {
        TestFixtures.reset(db);
        for (String id : List.of("person-p1", "person-p2")) {
            db.update(
                    "INSERT INTO projects(id,owner_username,name,description,created_at) VALUES(?,?,?,'',CURRENT_TIMESTAMP)",
                    id,
                    id.endsWith("1") ? "alice" : "bob",
                    id);
        }
        db.update(
                "INSERT INTO project_members(project_id,username,member_role) VALUES('person-p1','editor','EDITOR')");
        db.update(
                "INSERT INTO project_members(project_id,username,member_role) VALUES('person-p2','editor','REVIEWER')");
        db.update(
                "INSERT INTO project_members(project_id,username,member_role) VALUES('person-p1','viewer','VIEWER')");
    }

    private String provision(String username, List<Map<String, String>> assignments) {
        return JSON.writeValueAsString(
                Map.of(
                        "username",
                        username,
                        "displayName",
                        "人员测试",
                        "password",
                        "Test-Only-Password-2026",
                        "role",
                        "MEMBER",
                        "enabled",
                        true,
                        "assignments",
                        assignments));
    }

    private Map<String, String> grant(String project, String role) {
        return Map.of("projectId", project, "role", role);
    }

    private String change(
            String project, List<Map<String, String>> base, List<Map<String, String>> desired) {
        var body = new java.util.LinkedHashMap<String, Object>();
        if (project != null) body.put("projectId", project);
        body.put("base", base);
        body.put("assignments", desired);
        return JSON.writeValueAsString(body);
    }

    @Test
    void pagingCountsOnlyVisibleProjectsAndRetainsLiteralDescriptions() throws Exception {
        db.update("UPDATE projects SET description='100% 精确检索' WHERE id='person-p1'");
        mvc.perform(
                        get("/api/v1/projects/page")
                                .param("q", "100%")
                                .param("size", "1")
                                .with(user("viewer")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(1))
                .andExpect(jsonPath("$.data.items[0].id").value("person-p1"));
        mvc.perform(
                        get("/api/v1/projects/page")
                                .param("q", "person-p")
                                .param("page", "2")
                                .param("size", "1")
                                .with(user("viewer")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(1))
                .andExpect(jsonPath("$.data.items").isEmpty());
        mvc.perform(get("/api/v1/personnel/editor/projects").with(user("viewer")))
                .andExpect(status().isForbidden());
        mvc.perform(
                        get("/api/v1/personnel/editor/projects")
                                .param("q", "person-p")
                                .param("assigned", "true")
                                .param("page", "2")
                                .param("size", "1")
                                .with(user("admin")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(2))
                .andExpect(jsonPath("$.data.items[0].projectId").value("person-p2"));
    }

    @Test
    void conflictingMultiPageChangeRollsBackEarlierRoles() throws Exception {
        String changes =
                """
          {"changes":[
            {"projectId":"person-p1","base":[{"projectId":"person-p1","role":"EDITOR"}],"assignments":[]},
            {"projectId":"person-p2","base":[{"projectId":"person-p2","role":"VIEWER"}],"assignments":[]}
          ]}
          """;
        mvc.perform(
                        put("/api/v1/personnel/editor/project-changes")
                                .contentType("application/json")
                                .content(changes)
                                .with(user("admin"))
                                .with(csrf()))
                .andExpect(status().isConflict());
        assertEquals(
                "EDITOR",
                db.queryForObject(
                        "SELECT member_role FROM project_members WHERE username='editor' AND project_id='person-p1'",
                        String.class));
    }

    @Test
    void administratorCreatesAccountAndDifferentProjectRolesTogether() throws Exception {
        mvc.perform(
                        post("/api/v1/personnel")
                                .with(user("admin"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        provision(
                                                "provisioned",
                                                List.of(
                                                        grant("person-p1", "EDITOR"),
                                                        grant("person-p2", "VIEWER")))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.username").value("provisioned"));
        assertEquals(
                2,
                db.queryForObject(
                        "SELECT COUNT(*) FROM project_members WHERE username='provisioned'",
                        Integer.class));
        mvc.perform(get("/api/v1/personnel").param("q", "provisioned").with(user("admin")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(1))
                .andExpect(jsonPath("$.data.items[0].assignments.length()").value(2));
    }

    @Test
    void filtersAreServerSideAndScopedMetadataDoesNotLeakOtherProjects() throws Exception {
        mvc.perform(
                        get("/api/v1/personnel")
                                .with(user("admin"))
                                .param("projectId", "person-p2")
                                .param("role", "REVIEWER")
                                .param("size", "1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(1))
                .andExpect(jsonPath("$.data.items[0].username").value("editor"));
        mvc.perform(
                        get("/api/v1/personnel")
                                .with(user("alice"))
                                .param("projectId", "person-p1")
                                .param("q", "editor"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.items[0].role").isEmpty())
                .andExpect(jsonPath("$.data.items[0].assignments.length()").value(1))
                .andExpect(jsonPath("$.data.items[0].assignments[0].projectId").value("person-p1"));
        mvc.perform(get("/api/v1/personnel").with(user("alice"))).andExpect(status().isForbidden());
        mvc.perform(get("/api/v1/personnel").with(user("alice")).param("projectId", "person-p2"))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/personnel").with(user("admin")).param("role", "TYPO"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void failedOrDuplicateProvisionDoesNotLeavePartialAccountOrGrants() throws Exception {
        mvc.perform(
                        post("/api/v1/personnel")
                                .with(user("admin"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        provision(
                                                "rollback-person",
                                                List.of(
                                                        grant("person-p1", "EDITOR"),
                                                        grant("missing-project", "VIEWER")))))
                .andExpect(status().isNotFound());
        assertEquals(
                0,
                db.queryForObject(
                        "SELECT COUNT(*) FROM app_users WHERE username='rollback-person'",
                        Integer.class));
        mvc.perform(
                        post("/api/v1/personnel")
                                .with(user("admin"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        provision("editor", List.of(grant("person-p1", "VIEWER")))))
                .andExpect(status().isConflict());
        assertEquals(
                "EDITOR",
                db.queryForObject(
                        "SELECT member_role FROM project_members WHERE username='editor' AND project_id='person-p1'",
                        String.class));
        mvc.perform(
                        post("/api/v1/personnel")
                                .with(user("admin"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        provision(
                                                "duplicate-project",
                                                List.of(
                                                        grant("person-p1", "EDITOR"),
                                                        grant("person-p1", "VIEWER")))))
                .andExpect(status().isBadRequest());
    }

    @Test
    void ownerCanOnlyManageExistingUsersInsideOwnedProject() throws Exception {
        mvc.perform(
                        put("/api/v1/personnel/reviewer/projects")
                                .with(user("alice"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        change(
                                                "person-p1",
                                                List.of(),
                                                List.of(grant("person-p1", "REVIEWER")))))
                .andExpect(status().isNoContent());
        mvc.perform(
                        put("/api/v1/personnel/reviewer/projects")
                                .with(user("alice"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        change(
                                                "person-p1",
                                                List.of(grant("person-p1", "REVIEWER")),
                                                List.of(grant("person-p2", "EDITOR")))))
                .andExpect(status().isForbidden());
        mvc.perform(
                        post("/api/v1/personnel")
                                .with(user("alice"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(provision("not-allowed", List.of())))
                .andExpect(status().isForbidden());
        mvc.perform(
                        put("/api/v1/personnel/reviewer/projects")
                                .with(user("viewer"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        change(
                                                "person-p1",
                                                List.of(),
                                                List.of(grant("person-p1", "EDITOR")))))
                .andExpect(status().isForbidden());
        mvc.perform(
                        put("/api/v1/personnel/reviewer/projects")
                                .with(user("alice"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        change(
                                                "person-p1",
                                                List.of(grant("person-p1", "REVIEWER")),
                                                List.of())))
                .andExpect(status().isNoContent());
    }

    @Test
    void staleSnapshotAndOwnerTransferAreRejected() throws Exception {
        String initial =
                change(
                        null,
                        List.of(grant("person-p1", "EDITOR"), grant("person-p2", "REVIEWER")),
                        List.of(grant("person-p1", "VIEWER")));
        mvc.perform(
                        put("/api/v1/personnel/editor/projects")
                                .with(user("admin"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(initial))
                .andExpect(status().isNoContent());
        mvc.perform(
                        put("/api/v1/personnel/editor/projects")
                                .with(user("admin"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(initial))
                .andExpect(status().isConflict());
        mvc.perform(
                        put("/api/v1/personnel/alice/projects")
                                .with(user("admin"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        change(
                                                null,
                                                List.of(grant("person-p1", "OWNER")),
                                                List.of())))
                .andExpect(status().isConflict());
        mvc.perform(
                        put("/api/v1/personnel/viewer/projects")
                                .with(user("alice"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        change(
                                                "person-p1",
                                                List.of(grant("person-p1", "VIEWER")),
                                                List.of(grant("person-p1", "OWNER")))))
                .andExpect(status().isBadRequest());
    }

    @Test
    void archivedProjectStillAllowsIamButDisabledUsersCannotGainAccess() throws Exception {
        db.update("UPDATE projects SET status='ARCHIVED' WHERE id='person-p1'");
        db.update("UPDATE app_users SET enabled=false WHERE username='reviewer'");
        mvc.perform(
                        put("/api/v1/personnel/reviewer/projects")
                                .with(user("alice"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        change(
                                                "person-p1",
                                                List.of(),
                                                List.of(grant("person-p1", "REVIEWER")))))
                .andExpect(status().isBadRequest());
        mvc.perform(
                        put("/api/v1/personnel/viewer/projects")
                                .with(user("alice"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        change(
                                                "person-p1",
                                                List.of(grant("person-p1", "VIEWER")),
                                                List.of(grant("person-p1", "EDITOR")))))
                .andExpect(status().isNoContent());
        mvc.perform(get("/api/v1/personnel").with(user("admin")).param("enabled", "false"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(1));
    }

    @Test
    void noCredentialsAndStrictInputsStayProtected() throws Exception {
        mvc.perform(get("/api/v1/personnel")).andExpect(status().isUnauthorized());
        mvc.perform(
                        post("/api/v1/personnel")
                                .with(user("admin"))
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(provision("without-csrf", List.of())))
                .andExpect(status().isForbidden());
        mvc.perform(
                        post("/api/v1/personnel")
                                .with(user("admin"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        provision(
                                                "owner-create",
                                                List.of(grant("person-p1", "OWNER")))))
                .andExpect(status().isBadRequest());
        mvc.perform(
                        put("/api/v1/personnel/viewer/projects")
                                .with(user("admin"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"base\":null,\"assignments\":[]}"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void provisionCanStartDisabledWithoutLosingProjectBindings() throws Exception {
        String body =
                provision("disabled-provision", List.of(grant("person-p1", "VIEWER")))
                        .replace("\"enabled\":true", "\"enabled\":false");
        mvc.perform(
                        post("/api/v1/personnel")
                                .with(user("admin"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(body))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.enabled").value(false))
                .andExpect(jsonPath("$.data.passwordHash").doesNotExist());
        assertEquals(
                1,
                db.queryForObject(
                        "SELECT COUNT(*) FROM project_members WHERE username='disabled-provision'",
                        Integer.class));
    }

    @Test
    void competingEmptyBaseUpdatesCannotSilentlyMergeDifferentGrants() throws Exception {
        var barrier = new java.util.concurrent.CyclicBarrier(2);
        try (var executor = java.util.concurrent.Executors.newFixedThreadPool(2)) {
            var futures = new java.util.ArrayList<java.util.concurrent.Future<Integer>>();
            for (String project : List.of("person-p1", "person-p2")) {
                futures.add(
                        executor.submit(
                                () -> {
                                    barrier.await();
                                    return mvc.perform(
                                                    put("/api/v1/personnel/reviewer/projects")
                                                            .with(user("admin"))
                                                            .with(csrf())
                                                            .contentType(MediaType.APPLICATION_JSON)
                                                            .content(
                                                                    change(
                                                                            null,
                                                                            List.of(),
                                                                            List.of(
                                                                                    grant(
                                                                                            project,
                                                                                            "VIEWER")))))
                                            .andReturn()
                                            .getResponse()
                                            .getStatus();
                                }));
            }
            var statuses = new java.util.ArrayList<Integer>();
            for (var future : futures)
                statuses.add(future.get(15, java.util.concurrent.TimeUnit.SECONDS));
            statuses.sort(Integer::compareTo);
            assertEquals(List.of(204, 409), statuses);
            assertEquals(
                    1,
                    db.queryForObject(
                            "SELECT COUNT(*) FROM project_members WHERE username='reviewer'",
                            Integer.class));
        }
    }
}
