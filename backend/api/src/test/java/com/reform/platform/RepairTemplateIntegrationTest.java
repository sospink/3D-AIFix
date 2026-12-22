package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.reform.platform.common.Values;
import com.reform.platform.modules.repair.service.WorkflowService;
import com.reform.platform.modules.task.service.TaskService;
import com.reform.platform.modules.template.service.RepairTemplateService;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.server.ResponseStatusException;

@SpringBootTest(classes = {AifixApplication.class, WorkflowIntegrationTest.Storage.class})
@AutoConfigureMockMvc
@ActiveProfiles("test")
class RepairTemplateIntegrationTest {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;
    @Autowired WorkflowService flow;
    @Autowired TaskService tasks;
    @Autowired RepairTemplateService templates;
    WorkflowIntegrationTest workflow;
    final String base = "/api/v1/projects/p/repair-templates";

    @BeforeEach
    void setup() {
        workflow = new WorkflowIntegrationTest();
        workflow.db = db;
        workflow.flow = flow;
        workflow.tasks = tasks;
        workflow.mvc = mvc;
        workflow.setup();
    }

    Map<String, Object> create(String name) {
        return templates.create(
                "p",
                Map.of(
                        "name",
                        name,
                        "goal",
                        "补齐人工确认的缺口，保留现有几何",
                        "constraints",
                        "不得自动封闭功能开口",
                        "description",
                        "人工目标配方"),
                "editor");
    }

    Map<String, Object> readyAsset() {
        return workflow.finishAnalysis(workflow.upload());
    }

    Map<String, Object> payload(String task) {
        return Values.object(
                db.queryForObject("SELECT payload FROM task_runs WHERE id=?", String.class, task));
    }

    Map<String, Object> completePlan(Map<String, Object> created) {
        var task = tasks.claimPlan("template-planner");
        assertFalse(
                Values.object(task.get("payload")).containsKey("templateSnapshot"),
                "Unconsumed metadata must not enter strict Harness schema");
        String version = payload(task.get("id").toString()).get("assetVersionId").toString();
        tasks.completePlan(
                task.get("id").toString(),
                task.get("leaseToken").toString(),
                Map.of(
                        "kind",
                        "AGENT_PLAN",
                        "status",
                        "DRAFT_REQUIRES_REVIEW",
                        "draft",
                        workflow.draft(version),
                        "evidenceSource",
                        "MESH_ANALYSIS",
                        "model",
                        "UNIT_TEST",
                        "harnessVersion",
                        "0.2.3a3",
                        "observedToolNames",
                        List.of("get_asset_analysis", "get_repair_methods")));
        return flow.plan(created.get("id").toString(), "alice");
    }

    @Test
    void createSearchPaginateEditDisableAndHistoryPersistRealProjectData() throws Exception {
        var created = create("  盖板配方  ");
        String id = created.get("id").toString();
        assertEquals("盖板配方", created.get("name"));
        assertEquals(1, created.get("revision"));
        assertEquals(true, created.get("enabled"));
        assertFalse(created.containsKey("nameKey"));
        java.time.Instant.parse(created.get("createdAt").toString());
        mvc.perform(get(base).with(user("viewer")).param("q", "盖板").param("size", "1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(1))
                .andExpect(jsonPath("$.data.items[0].id").value(id));
        var changed =
                templates.update(
                        "p",
                        id,
                        Map.of("revision", 1, "goal", "新的目标文字", "enabled", false),
                        "alice");
        assertEquals(2, changed.get("revision"));
        assertEquals("新的目标文字", changed.get("goal"));
        mvc.perform(get(base).with(user("reviewer")).param("enabled", "true"))
                .andExpect(jsonPath("$.data.total").value(0));
        mvc.perform(get(base).with(user("reviewer")).param("enabled", "false"))
                .andExpect(jsonPath("$.data.total").value(1));
        mvc.perform(get(base + "/" + id + "/revisions").with(user("viewer")).param("size", "1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(2))
                .andExpect(jsonPath("$.data.items[0].revision").value(2))
                .andExpect(jsonPath("$.data.items[0].enabled").value(false));
        var history = templates.revisions("p", id, "viewer", 2, 1);
        var original = Values.object(((List<?>) history.get("items")).getFirst());
        assertEquals(1, original.get("revision"));
        assertEquals(true, original.get("enabled"));
        assertEquals(created.get("goal"), original.get("goal"));
    }

    @Test
    void templateValidationRejectsUnknownFieldsAndEveryInvalidRevisionShape() throws Exception {
        var created = create("严格字段");
        String id = created.get("id").toString();
        for (var forbidden :
                List.of(
                        Map.of("boundaryLoopId", "B001"),
                        Map.of("assetVersionId", "v1"),
                        Map.of("symmetryPlane", Map.of()),
                        Map.of("files", List.of()),
                        Map.of("parameters", Map.of()))) {
            var body = new LinkedHashMap<String, Object>(Map.of("name", "不能创建", "goal", "示例目标"));
            body.putAll(forbidden);
            mvc.perform(
                            post(base)
                                    .with(user("alice"))
                                    .with(csrf())
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(Values.encode(body)))
                    .andExpect(status().isBadRequest());
        }
        for (String revision :
                List.of(
                        "null",
                        "0",
                        "-1",
                        "1.0",
                        "1.5",
                        "true",
                        "\"1\"",
                        "2147483647",
                        "999999999999999999999")) {
            mvc.perform(
                            patch(base + "/" + id)
                                    .with(user("alice"))
                                    .with(csrf())
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content("{\"revision\":" + revision + ",\"name\":\"修改\"}"))
                    .andExpect(status().isBadRequest());
        }
        for (var body :
                List.of(
                        Map.of("name", " ", "goal", "目标"),
                        Map.of("name", "模板", "goal", " "),
                        Map.of("name", "a".repeat(81), "goal", "目标"),
                        Map.of("name", "模板", "goal", "a".repeat(1601)),
                        Map.of("name", "模板", "goal", "目标", "constraints", "a".repeat(301)),
                        Map.of("name", "模板", "goal", "目标", "enabled", "true"))) {
            mvc.perform(
                            post(base)
                                    .with(user("alice"))
                                    .with(csrf())
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(Values.encode(body)))
                    .andExpect(status().isBadRequest());
        }
        mvc.perform(
                        patch(base + "/" + id)
                                .with(user("alice"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"revision\":1}"))
                .andExpect(status().isBadRequest());
        mvc.perform(get(base).with(user("viewer")).param("enabled", "all"))
                .andExpect(status().isBadRequest());
        mvc.perform(get(base).with(user("viewer")).param("page", "0"))
                .andExpect(status().isBadRequest());
        mvc.perform(get(base).with(user("viewer")).param("size", "101"))
                .andExpect(status().isBadRequest());
        assertEquals(1, templates.get("p", id, "alice").get("revision"));
    }

    @Test
    void writesRequireProjectEditorAndActiveProjectWhileReadsRemainAuthorized() throws Exception {
        var created = create("权限配方");
        String id = created.get("id").toString();
        mvc.perform(get(base)).andExpect(status().isUnauthorized());
        mvc.perform(
                        post(base)
                                .with(user("alice"))
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"name\":\"缺CSRF\",\"goal\":\"目标\"}"))
                .andExpect(status().isForbidden());
        for (String person : List.of("viewer", "reviewer")) {
            mvc.perform(
                            post(base)
                                    .with(user(person))
                                    .with(csrf())
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content("{\"name\":\"只读\",\"goal\":\"目标\"}"))
                    .andExpect(status().isForbidden());
            mvc.perform(
                            patch(base + "/" + id)
                                    .with(user(person))
                                    .with(csrf())
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content("{\"revision\":1,\"enabled\":false}"))
                    .andExpect(status().isForbidden());
            mvc.perform(
                            delete(base + "/" + id)
                                    .param("revision", "1")
                                    .with(user(person))
                                    .with(csrf()))
                    .andExpect(status().isForbidden());
        }
        mvc.perform(get(base + "/" + id).with(user("bob"))).andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/projects/other/repair-templates/" + id).with(user("bob")))
                .andExpect(status().isNotFound());
        db.update("UPDATE projects SET status='ARCHIVED' WHERE id='p'");
        mvc.perform(get(base + "/" + id).with(user("viewer"))).andExpect(status().isOk());
        mvc.perform(
                        patch(base + "/" + id)
                                .with(user("admin"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"revision\":1,\"enabled\":false}"))
                .andExpect(status().isConflict());
        mvc.perform(delete(base + "/" + id).param("revision", "1").with(user("alice")).with(csrf()))
                .andExpect(status().isConflict());
    }

    @Test
    void namesAreProjectScopedCaseInsensitiveAndDeletionKeepsHistoryAndAudit() throws Exception {
        var created = create("  Plain Lid  ");
        String id = created.get("id").toString();
        var duplicate = assertThrows(ResponseStatusException.class, () -> create("plain lid"));
        assertEquals(409, duplicate.getStatusCode().value());
        templates.create("other", Map.of("name", "PLAIN LID", "goal", "其他项目可以同名"), "bob");
        var second = create("另一配方");
        assertThrows(
                ResponseStatusException.class,
                () ->
                        templates.update(
                                "p",
                                second.get("id").toString(),
                                Map.of("revision", 1, "name", "PLAIN LID"),
                                "editor"));
        templates.update("p", id, Map.of("revision", 1, "enabled", false), "editor");
        mvc.perform(delete(base + "/" + id).param("revision", "1").with(user("alice")).with(csrf()))
                .andExpect(status().isConflict());
        mvc.perform(delete(base + "/" + id).param("revision", "2").with(user("alice")).with(csrf()))
                .andExpect(status().isNoContent());
        mvc.perform(get(base + "/" + id).with(user("viewer"))).andExpect(status().isNotFound());
        mvc.perform(get(base + "/" + id + "/revisions").with(user("viewer")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(3))
                .andExpect(jsonPath("$.data.items[0].deleted").value(true))
                .andExpect(jsonPath("$.data.items[0].revision").value(3));
        create("plain lid");
        mvc.perform(
                        get("/api/v1/audit")
                                .with(user("viewer"))
                                .param("projectId", "p")
                                .param("q", id))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(3));
        mvc.perform(
                        get("/api/v1/audit")
                                .with(user("bob"))
                                .param("projectId", "other")
                                .param("q", id))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(0));
    }

    @Test
    void concurrentSameRevisionUpdatesHaveOneWinnerAndOneImmutableNewVersion() throws Exception {
        var created = create("并发配方");
        String id = created.get("id").toString();
        var pool = Executors.newFixedThreadPool(2);
        try {
            List<java.util.concurrent.Future<Integer>> attempts = new ArrayList<>();
            for (String goal : List.of("目标一", "目标二"))
                attempts.add(
                        pool.submit(
                                () -> {
                                    try {
                                        templates.update(
                                                "p",
                                                id,
                                                Map.of("revision", 1, "goal", goal),
                                                "editor");
                                        return 200;
                                    } catch (ResponseStatusException error) {
                                        return error.getStatusCode().value();
                                    }
                                }));
            var statuses = new ArrayList<Integer>();
            for (var attempt : attempts) statuses.add(attempt.get(10, TimeUnit.SECONDS));
            assertEquals(List.of(200, 409), statuses.stream().sorted().toList());
            assertEquals(2, templates.get("p", id, "viewer").get("revision"));
            assertEquals(2L, templates.revisions("p", id, "viewer", 1, 20).get("total"));
        } finally {
            pool.shutdownNow();
            assertTrue(pool.awaitTermination(5, TimeUnit.SECONDS));
        }
    }

    @Test
    void planningRejectsPartialCrossProjectDisabledOrStaleTemplateReferencesWithoutQueuing()
            throws Exception {
        var asset = readyAsset();
        String aid = asset.get("id").toString();
        var created = create("应用校验");
        String id = created.get("id").toString();
        for (String fields :
                List.of(
                        "\"templateId\":\"" + id + "\"",
                        "\"templateRevision\":1",
                        "\"templateId\":\"" + id + "\",\"templateRevision\":1.0",
                        "\"templateId\":\"" + id + "\",\"templateRevision\":\"1\"")) {
            mvc.perform(
                            post("/api/v1/assets/" + aid + "/plans")
                                    .with(user("editor"))
                                    .with(csrf())
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content("{\"goal\":\"实际目标\"," + fields + "}"))
                    .andExpect(status().isBadRequest());
        }
        var other = templates.create("other", Map.of("name", "其他模板", "goal", "不应跨项目"), "bob");
        assertEquals(
                404,
                assertThrows(
                                ResponseStatusException.class,
                                () ->
                                        flow.createPlan(
                                                aid,
                                                "实际目标",
                                                other.get("id").toString(),
                                                1,
                                                "editor"))
                        .getStatusCode()
                        .value());
        templates.update("p", id, Map.of("revision", 1, "goal", "已更新"), "editor");
        assertEquals(
                409,
                assertThrows(
                                ResponseStatusException.class,
                                () -> flow.createPlan(aid, "实际目标", id, 1, "editor"))
                        .getStatusCode()
                        .value());
        templates.update("p", id, Map.of("revision", 2, "enabled", false), "editor");
        assertEquals(
                409,
                assertThrows(
                                ResponseStatusException.class,
                                () -> flow.createPlan(aid, "实际目标", id, 3, "editor"))
                        .getStatusCode()
                        .value());
        assertEquals(0, db.queryForObject("SELECT COUNT(*) FROM repair_plans", Integer.class));
        assertEquals(
                0,
                db.queryForObject(
                        "SELECT COUNT(*) FROM task_runs WHERE task_type='AGENT_PLAN'",
                        Integer.class));
    }

    @Test
    void planRepairAndArchiveFreezeTemplateEvenAfterEditDisableAndDelete() {
        var asset = readyAsset();
        var original = create("冻结配方");
        String id = original.get("id").toString();
        String actualGoal = "用户基于配方调整后的目标：仅修补B001，不改变已有几何。";
        var requested = flow.createPlan(asset.get("id").toString(), actualGoal, id, 1, "editor");
        var plan = flow.plan(requested.get("id").toString(), "viewer");
        var frozen = Values.object(plan.get("templateSnapshot"));
        assertEquals("PROJECT_TEMPLATE", frozen.get("source"));
        assertEquals(id, frozen.get("id"));
        assertEquals(1, frozen.get("revision"));
        assertEquals(actualGoal, plan.get("goal"));
        assertNotEquals(actualGoal, frozen.get("goal"));
        assertFalse(frozen.containsKey("boundaryLoopId"));
        assertFalse(frozen.containsKey("parameters"));
        assertEquals(frozen, payload(requested.get("taskId").toString()).get("templateSnapshot"));
        assertEquals(
                frozen,
                tasks.get(requested.get("taskId").toString(), "viewer").get("templateSnapshot"));
        templates.update(
                "p", id, Map.of("revision", 1, "enabled", false, "goal", "后来更新的配方"), "alice");
        templates.delete("p", id, 2, "alice");
        plan = completePlan(requested);
        assertEquals(frozen, plan.get("templateSnapshot"));
        assertEquals("DRAFT", plan.get("status"));
        String planId = plan.get("id").toString();
        assertThrows(
                ResponseStatusException.class,
                () -> flow.approve(planId, false, Map.of("boundaryLoopId", "B001"), "alice"));
        var repaired = workflow.finishRepair(plan, workflow.quality());
        String candidate = repaired.get("outputVersionId").toString();
        String repairTask =
                db.queryForObject(
                        "SELECT id FROM task_runs WHERE task_type='REPAIR_MODEL'", String.class);
        assertEquals(frozen, payload(repairTask).get("templateSnapshot"));
        var decision =
                flow.decide(
                        asset.get("id").toString(), candidate, "ADOPT", "单元测试验证冻结模板来源", "reviewer");
        var manifest =
                Values.object(
                        flow.archive(decision.get("archiveId").toString(), "viewer")
                                .get("manifest"));
        assertEquals(frozen, manifest.get("templateSnapshot"));
        assertEquals(frozen, Values.object(manifest.get("plan")).get("templateSnapshot"));
        assertEquals(
                frozen,
                Values.object(Values.object(manifest.get("execution")).get("payload"))
                        .get("templateSnapshot"));
        assertEquals(
                frozen,
                Values.object(Values.object(manifest.get("planningExecution")).get("payload"))
                        .get("templateSnapshot"));
    }

    @Test
    void plansWithoutTemplatesRemainCompatibleAndTheirWorkerPayloadHasNoTemplateFields() {
        var asset = readyAsset();
        var requested = flow.createPlan(asset.get("id").toString(), "手工目标", "editor");
        assertNull(flow.plan(requested.get("id").toString(), "viewer").get("templateSnapshot"));
        var claimed = tasks.claimPlan("legacy-planner");
        assertFalse(Values.object(claimed.get("payload")).containsKey("templateSnapshot"));
        assertEquals("手工目标", Values.object(claimed.get("payload")).get("goal"));
    }
}
