package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;

import com.reform.platform.common.Values;
import com.reform.platform.modules.reference.service.VersionContextService;
import com.reform.platform.modules.repair.dto.SuggestionPlanRequest;
import com.reform.platform.modules.repair.service.RepairSuggestionService;
import java.util.List;
import java.util.Map;
import java.util.concurrent.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.web.server.ResponseStatusException;

@SpringBootTest(classes = {AifixApplication.class, WorkflowIntegrationTest.Storage.class})
@ActiveProfiles("test")
class RepairSuggestionIntegrationTest {
    @Autowired JdbcTemplate db;
    @Autowired RepairSuggestionService suggestions;
    @Autowired VersionContextService contexts;
    final List<Map<String, Object>> choices =
            List.of(
                    Map.of("boundaryLoopId", "B001", "role", "REPAIR"),
                    Map.of("boundaryLoopId", "B002", "role", "OPENING"));

    @BeforeEach
    void setup() {
        TestFixtures.reset(db);
        db.update(
                "INSERT INTO projects(id,owner_username,name,description,created_at) VALUES('p','alice','test','',CURRENT_TIMESTAMP)");
        db.update(
                "INSERT INTO project_members(project_id,username,member_role) VALUES('p','viewer','VIEWER')");
        db.update(
                "INSERT INTO assets(id,project_id,name,units,up_axis,status,current_version_id,created_by,created_at,updated_at) VALUES('a','p','test','mm','Y','READY','v','alice',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)");
        var a =
                Map.of(
                        "kind",
                        "MESH_ANALYSIS",
                        "boundaryLoops",
                        List.of(Map.of("id", "B001"), Map.of("id", "B002")),
                        "supportedStrategies",
                        List.of("multi_boundary_patch_v1"),
                        "multiBoundaryPatch",
                        Map.of("eligible", true, "boundaryLoopIds", List.of("B001", "B002")));
        db.update(
                "INSERT INTO asset_versions(id,asset_id,kind,status,analysis_json,created_at) VALUES ('v','a','CANONICAL','READY',?,CURRENT_TIMESTAMP)",
                Values.encode(a));
    }

    @Test
    void bindingRolesAndRollback() {
        assertNull(suggestions.current("a", "v", "viewer"));
        assertEquals(403, fails(() -> suggestions.recognize("a", "v", "viewer")));
        assertEquals(404, fails(() -> suggestions.recognize("a", "unknown", "alice")));
        var result = suggestions.recognize("a", "v", "alice");
        String id = (String) result.get("id");
        assertEquals(id, suggestions.current("a", "v", "viewer").get("id"));
        assertEquals(id, suggestions.recognize("a", "v", "alice").get("id"));
        assertEquals(
                403,
                fails(
                        () ->
                                suggestions.generate(
                                        "a",
                                        "v",
                                        id,
                                        new SuggestionPlanRequest(0, "plan", choices),
                                        "viewer")));
        assertEquals(
                400,
                fails(
                        () ->
                                suggestions.generate(
                                        "a",
                                        "v",
                                        id,
                                        new SuggestionPlanRequest(0, "", choices),
                                        "alice")));
        assertEquals(0, contexts.revision("v"));
        contexts.update("a", "v", 0, choices, "", "alice");
        assertEquals(
                409,
                fails(
                        () ->
                                suggestions.generate(
                                        "a",
                                        "v",
                                        id,
                                        new SuggestionPlanRequest(0, "plan", choices),
                                        "alice")));
        assertNotEquals(id, suggestions.recognize("a", "v", "alice").get("id"));
    }

    @Test
    void reviewerReadsAppliedOverrideAndSavedHumanNote() {
        db.update(
                "INSERT INTO project_members(project_id,username,member_role) VALUES('p','reviewer','REVIEWER')");
        contexts.update(
                "a",
                "v",
                0,
                List.of(
                        Map.of(
                                "boundaryLoopId",
                                "B001",
                                "role",
                                "OPENING",
                                "note",
                                "手工测量：2mm",
                                "name",
                                "原名称")),
                "",
                "alice");
        var suggestion = suggestions.recognize("a", "v", "alice");
        var original = VersionContextService.list(suggestion.get("items"));
        var item =
                original.stream()
                        .filter(s -> "B001".equals(s.get("boundaryLoopId")))
                        .findFirst()
                        .orElseThrow();
        var changed =
                List.of(
                        Map.<String, Object>of(
                                "boundaryLoopId",
                                "B001",
                                "role",
                                "REPAIR",
                                "name",
                                "待修缺口",
                                "note",
                                item.get("reason")),
                        choices.get(1));
        suggestions.generate(
                "a",
                "v",
                suggestion.get("id").toString(),
                new SuggestionPlanRequest(1, "fill", changed),
                "alice");
        var restored = suggestions.current("a", "v", "reviewer");
        assertEquals("OPENING", item.get("role"));
        assertEquals(original, restored.get("items"));
        var applied = VersionContextService.list(restored.get("appliedSelections")).getFirst();
        assertEquals("REPAIR", applied.get("role"));
        assertEquals("手工测量：2mm", applied.get("note"));
        assertEquals("待修缺口", applied.get("name"));
    }

    @Test
    void simultaneousGenerateFreezesExactlyOneContextAndHarnessTask() throws Exception {
        String id = (String) suggestions.recognize("a", "v", "alice").get("id");
        var input = new SuggestionPlanRequest(0, "fill B001", choices);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var gate = new CountDownLatch(1);
            Callable<String> run =
                    () -> {
                        gate.await();
                        return suggestions.generate("a", "v", id, input, "alice").id();
                    };
            var first = pool.submit(run);
            var second = pool.submit(run);
            gate.countDown();
            assertEquals(first.get(10, TimeUnit.SECONDS), second.get(10, TimeUnit.SECONDS));
        }
        assertEquals(1, contexts.revision("v"));
        assertEquals(1, db.queryForObject("SELECT COUNT(*) FROM repair_plans", Integer.class));
        var payload =
                Values.object(
                        db.queryForObject(
                                "SELECT payload FROM task_runs WHERE task_type='AGENT_PLAN'",
                                String.class));
        var recognition = Values.object(payload.get("autoRecognition"));
        assertEquals("multi_boundary_patch_v1", recognition.get("strategy"));
        assertEquals(
                Map.of("boundaryLoopIds", List.of("B001"), "removeDegenerateFaces", true),
                recognition.get("parameters"));
        assertEquals(1, ((List<?>) recognition.get("options")).size());
        assertEquals(id, Values.object(payload.get("recognitionSnapshot")).get("suggestionId"));
        assertNotNull(suggestions.current("a", "v", "viewer").get("planId"));
        String previous = (String) suggestions.current("a", "v", "viewer").get("planId");
        assertEquals(409, fails(() -> suggestions.recognize("a", "v", previous, "alice")));
        db.update("UPDATE task_runs SET status='FAILED' WHERE plan_id=?", previous);
        var retry = suggestions.recognize("a", "v", previous, "alice");
        assertNotEquals(id, retry.get("id"));
        assertEquals(retry.get("id"), suggestions.recognize("a", "v", previous, "alice").get("id"));
        assertEquals(
                409,
                fails(
                        () ->
                                suggestions.generate(
                                        "a",
                                        "v",
                                        id,
                                        new SuggestionPlanRequest(0, "changed", choices),
                                        "alice")));
    }

    private int fails(Runnable action) {
        return assertThrows(ResponseStatusException.class, action::run).getStatusCode().value();
    }
}
