package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.reform.platform.common.Values;
import com.reform.platform.modules.asset.dto.WorkingVersionRequest;
import com.reform.platform.modules.asset.service.AssetQueryService;
import com.reform.platform.modules.repair.dto.RepairFeedbackRequest;
import com.reform.platform.modules.repair.service.RepairFeedbackService;
import com.reform.platform.modules.repair.service.RepairPlanService;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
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
class RepairFeedbackIntegrationTest {
    @Autowired JdbcTemplate db;
    @Autowired MockMvc mvc;
    @Autowired RepairFeedbackService feedback;
    @Autowired RepairPlanService plans;
    @Autowired AssetQueryService queries;
    String parent;

    @BeforeEach
    void setup() {
        TestFixtures.reset(db);
        db.update(
                "INSERT INTO projects(id,owner_username,name,description,created_at) VALUES('p','alice','Feedback tests','',CURRENT_TIMESTAMP)");
        db.update(
                "INSERT INTO project_members(project_id,username,member_role) VALUES('p','viewer','VIEWER')");
        db.update(
                "INSERT INTO assets(id,project_id,name,units,up_axis,status,current_version_id,created_by,created_at,updated_at) VALUES('a','p','Fixture','mm','Y','READY','v','alice',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)");
        db.update(
                "INSERT INTO asset_versions(id,asset_id,kind,status,analysis_json,created_at) VALUES('v','a','CANONICAL','READY',?,CURRENT_TIMESTAMP)",
                Values.encode(
                        Map.of(
                                "kind",
                                "MESH_ANALYSIS",
                                "assetVersionId",
                                "v",
                                "boundaryLoops",
                                List.of())));
        parent = repairTask("root-plan");
    }

    String repairTask(String plan) {
        String id = UUID.randomUUID().toString();
        db.update(
                "INSERT INTO task_runs(id,owner_username,task_type,payload,status,error_code,project_id,asset_id,input_version_id,plan_id,created_at,updated_at) VALUES(?,'alice','REPAIR_MODEL',?,'FAILED','FREEFORM_OBSERVED_HOLDOUT_FAILED','p','a','v',?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",
                id,
                Values.encode(
                        Map.of(
                                "contextRevision",
                                0,
                                "strategy",
                                "freeform_patch_v1",
                                "parameters",
                                Map.of("boundaryLoopId", "B001"))),
                plan);
        return id;
    }

    RepairFeedbackRequest request(String task) {
        return new RepairFeedbackRequest(UUID.randomUUID().toString(), task, "依据观测留出检查改进局部曲面");
    }

    void reject(int status, Runnable action) {
        assertEquals(
                status,
                assertThrows(ResponseStatusException.class, action::run).getStatusCode().value());
    }

    @Test
    void createsImmutableEvidenceAndPlainRetryReturnsSameDraftWithoutExecution() {
        var input = request(parent);
        var created = feedback.create("a", input, "alice");
        assertEquals(created, feedback.create("a", input, "alice"));
        assertEquals(1, queries.plan(created.id(), "alice").get("feedbackRound"));
        assertEquals(parent, queries.plan(created.id(), "alice").get("feedbackParentTaskId"));
        var payload =
                Values.object(
                        db.queryForObject(
                                "SELECT payload FROM task_runs WHERE id=?",
                                String.class,
                                created.taskId()));
        var frozen = Values.object(payload.get("repairFeedback"));
        assertEquals(1, frozen.get("round"));
        assertEquals("FREEFORM_OBSERVED_HOLDOUT_FAILED", frozen.get("errorCode"));
        assertEquals(parent, frozen.get("parentTaskId"));
        assertEquals(
                1,
                db.queryForObject("SELECT COUNT(*) FROM repair_feedback_actions", Integer.class));
        assertEquals(
                1,
                db.queryForObject(
                        "SELECT COUNT(*) FROM task_runs WHERE task_type='REPAIR_MODEL'",
                        Integer.class));
        db.update("UPDATE task_runs SET error_code='OTHER' WHERE id=?", parent);
        assertEquals(
                "FREEFORM_OBSERVED_HOLDOUT_FAILED",
                Values.object(
                                db.queryForObject(
                                        "SELECT evidence_json FROM repair_feedback_actions",
                                        String.class))
                        .get("errorCode"));
        reject(
                409,
                () ->
                        feedback.create(
                                "a",
                                new RepairFeedbackRequest(input.requestId(), parent, "Changed"),
                                "alice"));
        reject(409, () -> feedback.create("a", request(parent), "alice"));
    }

    @Test
    void requiresCurrentAuthorityVersionContextAndKnownTerminalOutcome() throws Exception {
        reject(403, () -> feedback.create("a", request(parent), "viewer"));
        reject(404, () -> feedback.create("a", request(parent), "bob"));
        db.update("UPDATE task_runs SET asset_id='other' WHERE id=?", parent);
        reject(404, () -> feedback.create("a", request(parent), "alice"));
        db.update("UPDATE task_runs SET asset_id='a',input_version_id='old' WHERE id=?", parent);
        reject(409, () -> feedback.create("a", request(parent), "alice"));
        db.update(
                "UPDATE task_runs SET input_version_id='v',payload=? WHERE id=?",
                "{\"contextRevision\":99}",
                parent);
        reject(409, () -> feedback.create("a", request(parent), "alice"));
        db.update("UPDATE task_runs SET payload=? WHERE id=?", "{\"contextRevision\":0}", parent);
        for (String state : List.of("RUNNING", "CANCELLED", "CANCEL_REQUESTED", "COMPLETED")) {
            db.update("UPDATE task_runs SET status=? WHERE id=?", state, parent);
            reject(409, () -> feedback.create("a", request(parent), "alice"));
        }
        mvc.perform(
                        post("/api/v1/assets/a/repair-feedback")
                                .with(user("alice"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"parentTaskId\":\"bad\"}"))
                .andExpect(status().isBadRequest());
        mvc.perform(
                        post("/api/v1/assets/a/repair-feedback")
                                .with(user("alice"))
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(Values.encode(request(parent))))
                .andExpect(status().isForbidden());
    }

    @Test
    void linearFeedbackStopsAtTwoRoundsAndArchivedProjectCannotSubmit() {
        var first = feedback.create("a", request(parent), "alice");
        db.update("UPDATE task_runs SET status='COMPLETED' WHERE id=?", first.taskId());
        String secondParent = repairTask(first.planId());
        var second = feedback.create("a", request(secondParent), "alice");
        assertEquals(
                2,
                db.queryForObject(
                        "SELECT round_number FROM repair_feedback_actions WHERE plan_id=?",
                        Integer.class,
                        second.id()));
        db.update("UPDATE task_runs SET status='COMPLETED' WHERE id=?", second.taskId());
        String thirdParent = repairTask(second.planId());
        reject(409, () -> feedback.create("a", request(thirdParent), "alice"));
        db.update("UPDATE projects SET status='ARCHIVED' WHERE id='p'");
        reject(409, () -> feedback.create("a", request(parent), "alice"));
    }

    @Test
    void concurrentSameRequestCreatesOnlyOneFeedbackPlan() throws Exception {
        var input = request(parent);
        CountDownLatch start = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var first =
                    pool.submit(
                            () -> {
                                start.await();
                                return feedback.create("a", input, "alice");
                            });
            var second =
                    pool.submit(
                            () -> {
                                start.await();
                                return feedback.create("a", input, "alice");
                            });
            start.countDown();
            assertEquals(first.get(10, TimeUnit.SECONDS), second.get(10, TimeUnit.SECONDS));
        }
        assertEquals(
                1,
                db.queryForObject("SELECT COUNT(*) FROM repair_feedback_actions", Integer.class));
    }

    @Test
    void freeformAndPreparationParametersAreStrictlyBoundedAtJavaEntry() {
        var draft =
                Map.<String, Object>of(
                        "strategy",
                        "freeform_patch_v1",
                        "requiresHumanConfirmation",
                        true,
                        "usesGPU",
                        false);
        var analysis =
                Map.<String, Object>of(
                        "supportedStrategies",
                        List.of("freeform_patch_v1"),
                        "boundaryLoops",
                        List.of(
                                Map.of(
                                        "id",
                                        "B001",
                                        "methodEligibility",
                                        Map.of("freeform_patch_v1", Map.of("eligible", true)))));
        assertDoesNotThrow(
                () ->
                        plans.validateParameters(
                                draft,
                                Map.of(
                                        "boundaryLoopId",
                                        "B001",
                                        "freeform",
                                        Map.of(
                                                "smoothing",
                                                .01,
                                                "targetEdgeMm",
                                                1,
                                                "maxDeviationMm",
                                                .1)),
                                analysis));
        for (Object invalid :
                List.of(
                        Map.of("targetEdgeMm", 0),
                        Map.of("smoothing", true),
                        Map.of("maxDeviationMm", 3),
                        Map.of("script", "code"),
                        List.of())) {
            reject(
                    400,
                    () ->
                            plans.validateParameters(
                                    draft,
                                    Map.of("boundaryLoopId", "B001", "freeform", invalid),
                                    analysis));
        }
        var request =
                Map.<String, Object>of(
                        "sourceVersionId",
                        "v",
                        "expectedCurrentVersionId",
                        "v",
                        "operation",
                        "PREPROCESS",
                        "requestId",
                        UUID.randomUUID().toString(),
                        "preprocessing",
                        Map.of(
                                "denoiseIterations",
                                2,
                                "maxDisplacementMm",
                                .03,
                                "featureAngleDegrees",
                                30,
                                "rotationDegrees",
                                List.of(90, 0, 0)));
        var parsed = WorkingVersionRequest.parse(request);
        assertEquals(.03, parsed.preprocessing().maxDisplacementMm());
        assertEquals(List.of(90.0, 0.0, 0.0), parsed.preprocessing().rotationDegrees());
    }
}
