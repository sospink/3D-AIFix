package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;

import com.reform.platform.common.Values;
import com.reform.platform.modules.repair.service.WorkflowService;
import com.reform.platform.modules.task.service.TaskService;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.server.ResponseStatusException;

@SpringBootTest(classes = {AifixApplication.class, WorkflowIntegrationTest.Storage.class})
@AutoConfigureMockMvc
@ActiveProfiles("test")
class InputQualityIntegrationTest {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;
    @Autowired WorkflowService flow;
    @Autowired TaskService tasks;
    WorkflowIntegrationTest fixture;

    @BeforeEach
    void setup() {
        fixture = new WorkflowIntegrationTest();
        fixture.mvc = mvc;
        fixture.db = db;
        fixture.flow = flow;
        fixture.tasks = tasks;
        fixture.setup();
    }

    void gate(Map<String, Object> evidence) {
        var asset = fixture.finishAnalysis(fixture.upload());
        var plan = fixture.createDraft(asset);
        String version = asset.get("currentVersionId").toString();
        var analysis =
                Values.object(
                        db.queryForObject(
                                "SELECT analysis_json FROM asset_versions WHERE id=?",
                                String.class,
                                version));
        analysis.putAll(evidence);
        // Simulate a model returning a registered strategy despite a measured topology blocker.
        db.update(
                "UPDATE asset_versions SET analysis_json=? WHERE id=?",
                Values.encode(analysis),
                version);
        var error =
                assertThrows(
                        ResponseStatusException.class,
                        () ->
                                flow.approve(
                                        plan.get("id").toString(),
                                        true,
                                        Map.of("boundaryLoopId", "B001"),
                                        "alice"));
        assertEquals(409, error.getStatusCode().value());
        assertEquals(
                0,
                db.queryForObject(
                        "SELECT COUNT(*) FROM task_runs WHERE task_type='REPAIR_MODEL'",
                        Integer.class));
        assertEquals("DRAFT", flow.plan(plan.get("id").toString(), "alice").get("status"));
    }

    @Test
    void explicitMeasuredBlockersCannotBeOverriddenByModelOrConfirmation() {
        gate(Map.of("automaticRepairBlockers", List.of("DUPLICATE_FACES")));
    }

    @Test
    void diagnosticGateRemainsIndependentOfOptionalBlockerSummary() {
        gate(
                Map.of(
                        "diagnostics",
                        List.of(
                                Map.of(
                                        "code",
                                        "NON_MANIFOLD_EDGES",
                                        "severity",
                                        "ERROR",
                                        "blocksAutomaticRepair",
                                        true))));
    }

    @Test
    void unusedVerticesWarningsDoNotBlockValidRepairAndSummaryReachesReadOnlyPlanner() {
        var asset = fixture.finishAnalysis(fixture.upload());
        String version = asset.get("currentVersionId").toString();
        var analysis =
                Values.object(
                        db.queryForObject(
                                "SELECT analysis_json FROM asset_versions WHERE id=?",
                                String.class,
                                version));
        var quality = Map.of("unusedVertexCount", 1, "referencedVertexCount", 3);
        analysis.put("inputQuality", quality);
        analysis.put("automaticRepairBlockers", List.of());
        analysis.put(
                "diagnostics",
                List.of(
                        Map.of(
                                "code",
                                "UNUSED_VERTICES",
                                "severity",
                                "WARNING",
                                "blocksAutomaticRepair",
                                false)));
        db.update(
                "UPDATE asset_versions SET analysis_json=? WHERE id=?",
                Values.encode(analysis),
                version);
        var plan = fixture.createDraft(asset);
        String task = plan.get("taskId").toString();
        var payload =
                Values.object(
                        db.queryForObject(
                                "SELECT payload FROM task_runs WHERE id=?", String.class, task));
        assertEquals(
                quality, Values.object(Values.object(payload.get("analysis")).get("inputQuality")));
        var result =
                flow.approve(
                        plan.get("id").toString(), true, Map.of("boundaryLoopId", "B001"), "alice");
        assertEquals("QUEUED", result.get("status"));
    }
}
