package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.reform.platform.common.Values;
import com.reform.platform.modules.project.service.DownloadPolicyService;
import com.reform.platform.modules.repair.service.WorkflowService;
import com.reform.platform.modules.task.service.TaskService;
import com.reform.platform.modules.workspace.service.WorkspaceOverviewService;
import com.reform.platform.modules.workspace.vo.ProjectOverviewView;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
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

/** Isolated SQL/API acceptance; no model, scanner or blockchain call is made. */
@SpringBootTest(classes = {AifixApplication.class, WorkflowIntegrationTest.Storage.class})
@AutoConfigureMockMvc
@ActiveProfiles("test")
class WorkspaceOverviewIntegrationTest {
    @Autowired JdbcTemplate db;
    @Autowired MockMvc mvc;
    @Autowired WorkflowService flow;
    @Autowired TaskService tasks;
    @Autowired WorkspaceOverviewService overview;
    @Autowired DownloadPolicyService policies;
    WorkflowIntegrationTest fixture;

    @BeforeEach
    void setup() {
        fixture = new WorkflowIntegrationTest();
        fixture.db = db;
        fixture.mvc = mvc;
        fixture.flow = flow;
        fixture.tasks = tasks;
        fixture.setup();
    }

    void asset(String id, String status, Instant created) {
        var timestamp = Timestamp.from(created);
        db.update(
                "INSERT INTO assets(id,project_id,name,units,up_axis,status,current_version_id,created_by,created_at,updated_at) VALUES(?,'p',?,'mm','Y',?,?,'alice',?,?)",
                id,
                "模型 " + id,
                status,
                id + "-input",
                timestamp,
                timestamp);
        db.update(
                "INSERT INTO asset_versions(id,asset_id,kind,status,created_at) VALUES(?,?,'CANONICAL','READY',?)",
                id + "-input",
                id,
                timestamp);
    }

    void plan(String id, String asset, String input, String status, Instant created) {
        db.update(
                "INSERT INTO repair_plans(id,asset_id,input_version_id,goal,status,draft_json,created_by,created_at) VALUES(?,?,?,'局部修复',?,'{}','alice',?)",
                id,
                asset,
                input,
                status,
                Timestamp.from(created));
    }

    void task(String id, String asset, String type, String status, Instant completed) {
        db.update(
                "INSERT INTO task_runs(id,owner_username,task_type,payload,status,project_id,asset_id,created_at,updated_at) VALUES(?,'alice',?,'{}',?,'p',?,?,?)",
                id,
                type,
                status,
                asset,
                Timestamp.from(completed),
                Timestamp.from(completed));
    }

    @Test
    void emptyProjectHasTrueZerosAndExactlySevenOrThirtyCalendarDays() {
        var result = overview.get("p", 7, "viewer");
        assertEquals("Asia/Shanghai", result.timezone());
        assertEquals("OPERATIONS", result.viewMode());
        assertEquals(0, result.metrics().assetTotal());
        assertEquals(0, result.metrics().pendingPlanTotal());
        assertEquals(7, result.trend().size());
        assertTrue(
                result.trend().stream()
                        .allMatch(point -> point.imported() == 0 && point.archived() == 0));
        assertEquals(result.today(), result.trend().getLast().date());
        assertTrue(result.stages().stream().allMatch(stage -> stage.count() == 0));
        assertTrue(result.assets().isEmpty());
        assertTrue(result.activity().isEmpty());
        assertEquals(30, overview.get("p", 30, "viewer").trend().size());
    }

    @Test
    void rolesAreCurrentProjectRolesAndAdminAlwaysUsesOperations() throws Exception {
        assertEquals("REVIEW", overview.get("p", 7, "reviewer").viewMode());
        for (String user : List.of("alice", "editor", "viewer", "admin"))
            assertEquals("OPERATIONS", overview.get("p", 7, user).viewMode());
        db.update(
                "UPDATE project_members SET member_role='VIEWER' WHERE project_id='p' AND username='reviewer'");
        assertEquals("OPERATIONS", overview.get("p", 7, "reviewer").viewMode());
        db.update(
                "UPDATE project_members SET member_role='REVIEWER' WHERE project_id='p' AND username='reviewer'");
        mvc.perform(get("/api/v1/projects/p/overview").with(user("reviewer")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.role").value("REVIEWER"))
                .andExpect(jsonPath("$.data.viewMode").value("REVIEW"));
        mvc.perform(
                        get("/api/v1/projects/p/overview?viewMode=REVIEW&role=REVIEWER")
                                .with(user("admin")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.viewMode").value("OPERATIONS"));
    }

    @Test
    void rejectsInvalidDaysAnonymousCrossProjectAndRevokedMembership() throws Exception {
        for (String days : List.of("0", "8", "31", "all", "7.0")) {
            mvc.perform(get("/api/v1/projects/p/overview?days=" + days).with(user("viewer")))
                    .andExpect(status().isBadRequest());
        }
        mvc.perform(get("/api/v1/projects/p/overview")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/projects/other/overview").with(user("viewer")))
                .andExpect(status().isNotFound());
        db.update("DELETE FROM project_members WHERE project_id='p' AND username='viewer'");
        mvc.perform(get("/api/v1/projects/p/overview").with(user("viewer")))
                .andExpect(status().isNotFound());
        db.update("UPDATE app_users SET enabled=false WHERE username='editor'");
        mvc.perform(get("/api/v1/projects/p/overview").with(user("editor")))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void metricsCoverWholeProjectWhilePriorityListIsBoundedAndSourceBindingIsStrict() {
        Instant now = Instant.now();
        for (int i = 0; i < 20; i++) asset("asset-" + i, "READY", now.minusSeconds(i));
        plan("pending-plan", "asset-19", "asset-19-input", "DRAFT", now);
        plan("old-plan", "asset-18", "wrong-input", "DRAFT", now);
        plan("active-plan", "asset-17", "asset-17-input", "DRAFT", now);
        task("active-task", "asset-17", "AGENT_PLAN", "RUNNING", now);
        db.update("UPDATE assets SET status='AWAITING_REVIEW' WHERE id='asset-16'");
        db.update(
                "INSERT INTO asset_versions(id,asset_id,kind,source_version_id,status,created_at) VALUES('candidate','asset-16','CANDIDATE','asset-16-input','READY',?)",
                Timestamp.from(now));
        db.update("UPDATE assets SET status='AWAITING_REVIEW' WHERE id='asset-15'");
        db.update(
                "INSERT INTO asset_versions(id,asset_id,kind,source_version_id,status,created_at) VALUES('wrong-candidate','asset-15','CANDIDATE','wrong-input','READY',?)",
                Timestamp.from(now));
        db.update("UPDATE assets SET deleted=true WHERE id='asset-0'");
        var result = overview.get("p", 7, "reviewer");
        assertEquals(19, result.metrics().assetTotal());
        assertEquals(1, result.metrics().pendingPlanTotal());
        assertEquals(1, result.metrics().pendingReviewTotal());
        assertEquals(12, result.assets().size());
        assertEquals("asset-16", result.assets().getFirst().id());
        assertEquals("candidate", result.assets().getFirst().candidateVersionId());
        assertEquals("asset-19", result.assets().get(1).id());
        assertEquals(
                19, result.stages().stream().mapToLong(ProjectOverviewView.Stage::count).sum());
    }

    @Test
    void calendarWindowHonorsShanghaiMidnightAndExcludesBothOutsideBoundaries() {
        LocalDate today = LocalDate.now(ZoneId.of("Asia/Shanghai"));
        Instant start = today.minusDays(6).atStartOfDay(ZoneId.of("Asia/Shanghai")).toInstant();
        Instant end = today.plusDays(1).atStartOfDay(ZoneId.of("Asia/Shanghai")).toInstant();
        asset("before", "READY", start.minusMillis(1));
        asset("first", "READY", start);
        asset("last", "READY", end.minusMillis(1));
        asset("future", "READY", end);
        var result = overview.get("p", 7, "viewer");
        assertEquals(4, result.metrics().assetTotal());
        assertEquals(1, result.trend().getFirst().imported());
        assertEquals(1, result.trend().getLast().imported());
        assertEquals(
                2,
                result.trend().stream().mapToLong(ProjectOverviewView.TrendPoint::imported).sum());
        assertTrue(
                result.activity().stream()
                        .noneMatch(
                                event ->
                                        event.assetId().equals("before")
                                                || event.assetId().equals("future")));
    }

    @Test
    void processedTaskMetricCountsCompletedGeometryTasksRatherThanAssetsOrModelCalls() {
        Instant now = Instant.now();
        asset("asset", "READY", now);
        task("analysis", "asset", "ANALYZE_MODEL", "COMPLETED", now);
        task("repair", "asset", "REPAIR_MODEL", "COMPLETED", now);
        task("failed", "asset", "REPAIR_MODEL", "FAILED", now);
        task("plan", "asset", "AGENT_PLAN", "COMPLETED", now);
        task("probe", "asset", "SYSTEM_PROBE", "COMPLETED", now);
        task("old", "asset", "REPAIR_MODEL", "COMPLETED", now.minusSeconds(60L * 60 * 24 * 40));
        var result = overview.get("p", 7, "viewer");
        assertEquals(2, result.metrics().processedTaskTotal());
        assertEquals(
                1,
                result.activity().stream()
                        .filter(event -> event.kind().equals("REPAIRED"))
                        .count());
    }

    @Test
    void archivedProjectRemainsReadableAndCurrentArchivePolicyRedactsEvidenceLinks() {
        var asset = fixture.finishAnalysis(fixture.upload());
        var plan = fixture.createDraft(asset);
        var repair = fixture.finishRepair(plan, fixture.quality());
        String assetId = asset.get("id").toString();
        String archive =
                flow.decide(
                                assetId,
                                repair.get("outputVersionId").toString(),
                                "ADOPT",
                                "Synthetic overview test",
                                "alice")
                        .get("archiveId")
                        .toString();
        var timestamp = Timestamp.from(Instant.now());
        db.update(
                "INSERT INTO archive_blockchain_evidence(archive_id,project_id,asset_id,archive_key,asset_key,source_hash,result_hash,evidence_hash,payload_json,chain_id,group_id,front_url,contract_address,signer_address,status,next_attempt_at,recorded_at,transaction_hash,created_at,updated_at) VALUES(?,'p',?,?,?,?,?,?,'{}',1,1,'http://127.0.0.1:1',?,?,'CONFIRMED',?,?,?,?,?)",
                archive,
                assetId,
                "a".repeat(64),
                "b".repeat(64),
                "c".repeat(64),
                "d".repeat(64),
                "e".repeat(64),
                "0x" + "1".repeat(40),
                "0x" + "2".repeat(40),
                timestamp,
                timestamp,
                "0x" + "3".repeat(64),
                timestamp,
                timestamp);
        var full = overview.get("p", 7, "viewer");
        assertEquals(1, full.metrics().archiveTotal());
        assertEquals(1, full.metrics().archivedAssetTotal());
        assertEquals(1, full.metrics().evidenceConfirmedTotal());
        assertEquals(
                1, full.trend().stream().mapToLong(ProjectOverviewView.TrendPoint::archived).sum());
        assertTrue(
                full.activity().stream()
                        .anyMatch(
                                event ->
                                        event.kind().equals("EVIDENCE")
                                                && event.transactionHash() != null));
        var policy = policies.get("p", "alice");
        var rules = Values.object(policy.get("rules"));
        var viewerRules = Values.object(rules.get("VIEWER"));
        viewerRules.put("ARCHIVE", false);
        rules.put("VIEWER", viewerRules);
        policies.update("p", Map.of("revision", policy.get("revision"), "rules", rules), "alice");
        db.update("UPDATE projects SET status='ARCHIVED' WHERE id='p'");
        var denied = overview.get("p", 7, "viewer");
        assertEquals(1, denied.metrics().evidenceConfirmedTotal());
        assertTrue(
                denied.activity().stream()
                        .allMatch(
                                event ->
                                        event.transactionHash() == null
                                                && event.archiveId() == null));
        assertEquals(1, denied.assets().size());
    }
}
