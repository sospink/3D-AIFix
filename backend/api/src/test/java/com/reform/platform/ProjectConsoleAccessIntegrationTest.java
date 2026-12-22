package com.reform.platform;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest(properties = "app.console.enabled=true")
@AutoConfigureMockMvc
@ActiveProfiles("test")
class ProjectConsoleAccessIntegrationTest {
    private static final String URL = "/api/v1/agent/console/access?projectId=p";
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;

    @BeforeEach
    void setup() {
        TestFixtures.reset(db);
        for (String project : List.of("p", "q")) {
            db.update(
                    "INSERT INTO projects(id,owner_username,name,description,created_at) VALUES(?, 'alice',?,'',CURRENT_TIMESTAMP)",
                    project,
                    project);
            db.update(
                    "INSERT INTO assets(id,project_id,name,units,up_axis,status,current_version_id,created_by,created_at,updated_at) VALUES(?,?,?,'mm','Y','READY',?,'alice',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",
                    "asset-" + project,
                    project,
                    "tray-" + project,
                    "v-" + project);
            db.update(
                    "INSERT INTO asset_versions(id,asset_id,kind,status,created_at,analysis_json) VALUES(?,?,'CANONICAL','READY',CURRENT_TIMESTAMP,?)",
                    "v-" + project,
                    "asset-" + project,
                    "{\"faceCount\":217,\"boundaryEdgeCount\":13,\"bounds\":{\"dimensions\":[20,5,16]},\"arbitraryRawField\":\"private\"}");
        }
        for (String name : List.of("viewer", "reviewer", "editor"))
            db.update(
                    "INSERT INTO project_members(project_id,username,member_role) VALUES('p',?,?)",
                    name,
                    name.toUpperCase(java.util.Locale.ROOT));
    }

    @Test
    void sessionAndRoleAreRechecked() throws Exception {
        mvc.perform(get(URL)).andExpect(status().isUnauthorized());
        for (String name : List.of("viewer", "reviewer", "alice", "editor", "admin"))
            mvc.perform(get(URL).with(user(name)))
                    .andExpect(status().isOk())
                    .andExpect(header().string("Cache-Control", "no-store"))
                    .andExpect(jsonPath("$.data.username").value(name))
                    .andExpect(jsonPath("$.data.admin").value(name.equals("admin")))
                    .andExpect(
                            jsonPath("$.data.canWrite")
                                    .value(List.of("admin", "editor").contains(name)));
        mvc.perform(get(URL).with(user("bob"))).andExpect(status().isNotFound());
        db.update("UPDATE project_members SET member_role='VIEWER' WHERE username='editor'");
        mvc.perform(get(URL).with(user("editor")))
                .andExpect(jsonPath("$.data.canWrite").value(false));
        db.update("UPDATE app_users SET enabled=false WHERE username='editor'");
        mvc.perform(get(URL).with(user("editor"))).andExpect(status().isUnauthorized());
        db.update("UPDATE projects SET status='ARCHIVED' WHERE id='p'");
        mvc.perform(get(URL).with(user("admin")))
                .andExpect(jsonPath("$.data.canWrite").value(false));
    }

    @Test
    void projectVersionAndContextAreVerified() throws Exception {
        mvc.perform(get(URL + "&assetId=asset-p").with(user("viewer")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.assetVersionId").value("v-p"))
                .andExpect(jsonPath("$.data.assetContext.faceCount").value(217))
                .andExpect(jsonPath("$.data.assetContext.dimensionsMm[2]").value(16))
                .andExpect(jsonPath("$.data.assetContext.arbitraryRawField").doesNotExist());
        mvc.perform(get(URL + "&assetId=asset-q").with(user("viewer")))
                .andExpect(status().isNotFound());
        mvc.perform(get(URL + "&assetId=asset-p&assetVersionId=v-q").with(user("admin")))
                .andExpect(status().isNotFound());
        mvc.perform(get(URL + "&assetVersionId=v-p").with(user("viewer")))
                .andExpect(status().isBadRequest());
    }

    @Test
    void repairHistoryRequiresTaskPlanVersionAndProjectAgreement() throws Exception {
        String valid = insertPlanTask("p", "p"), other = insertPlanTask("q", "q");
        insertPlanTask("p", "q");
        mvc.perform(get(URL).with(user("viewer")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.taskIds.length()").value(1))
                .andExpect(jsonPath("$.data.taskIds[0]").value(valid));
        mvc.perform(get("/api/v1/agent/console/access?projectId=q").with(user("admin")))
                .andExpect(jsonPath("$.data.taskIds[0]").value(other));
    }

    private String insertPlanTask(String project, String assetProject) {
        String task = UUID.randomUUID().toString(), plan = UUID.randomUUID().toString();
        db.update(
                "INSERT INTO repair_plans(id,asset_id,input_version_id,task_id,goal,status,created_by,created_at) VALUES(?,?,?,?,'fill','DRAFT','alice',CURRENT_TIMESTAMP)",
                plan,
                "asset-" + assetProject,
                "v-" + assetProject,
                task);
        db.update(
                "INSERT INTO task_runs(id,owner_username,task_type,payload,status,project_id,asset_id,input_version_id,plan_id,created_at,updated_at) VALUES(?,'alice','AGENT_PLAN','{}','COMPLETED',?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",
                task,
                project,
                "asset-" + assetProject,
                "v-" + assetProject,
                plan);
        return task;
    }
}
