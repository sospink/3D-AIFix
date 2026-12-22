package com.reform.platform;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.reform.platform.common.Values;
import com.reform.platform.config.IntegrationFiles;
import com.reform.platform.modules.asset.domain.ScanPreset;
import com.reform.platform.modules.project.service.DownloadPolicyService;
import com.reform.platform.modules.repair.domain.RepairRecognition;
import com.reform.platform.modules.task.service.TaskService;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.web.server.ResponseStatusException;

@SpringBootTest(
        classes = {AifixApplication.class, WorkflowIntegrationTest.Storage.class},
        properties = {
            "aifix.preset-mode=true",
            "AIFIX_PRESET_ASSEMBLY_PATH=fixture/assembly.glb",
            "spring.datasource.url=jdbc:h2:mem:preset;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1"
        })
@AutoConfigureMockMvc
@ActiveProfiles("test")
class PresetIntegrationTest {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;
    @Autowired TaskService tasks;
    @Autowired DownloadPolicyService downloads;

    private static final String HARNESS = "Bearer test-harness-token-not-for-deployment-1234567890";
    private static final String ASSEMBLE =
            "/api/v1/assets/torso/versions/torso-work/preset-assembly";

    @BeforeEach
    void setup() {
        TestFixtures.reset(db);
        for (String project : List.of("p", "other"))
            db.update(
                    "INSERT INTO projects(id,owner_username,name,description,created_at) VALUES(?,'alice',?,'',CURRENT_TIMESTAMP)",
                    project,
                    project);
        db.update(
                "INSERT INTO project_members(project_id,username,member_role) VALUES('p','viewer','VIEWER')");
    }

    @Test
    void onlyCurrentLeaseCanAdvanceTheApprovedRepairScope() {
        scan("torso", "p", ScanPreset.TORSO);
        var payload =
                Values.encode(
                        Map.of(
                                "strategy",
                                "multi_boundary_patch_v1",
                                "parameters",
                                Map.of("boundaryLoopIds", List.of("B001", "B003"))));
        db.update(
                "INSERT INTO task_runs(id,owner_username,project_id,asset_id,input_version_id,task_type,payload,status,created_at,updated_at) VALUES('repair','alice','p','torso','torso-work','REPAIR_MODEL',?,'QUEUED',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",
                payload);
        var job = tasks.claim("w", List.of("REPAIR_MODEL"));
        String lease = job.get("leaseToken").toString();
        tasks.recordRepairProgress("repair", lease, "PATCHING", 1);
        tasks.recordRepairProgress("repair", lease, "PATCHING", 1);
        var status = tasks.get("repair", "alice");
        assertEquals("RUNNING", status.get("status"));
        assertEquals(1, status.get("repairedLoops"));
        assertEquals(2, status.get("repairLoopTotal"));
        assertThrows(ResponseStatusException.class, () -> tasks.get("repair", "stranger"));
        assertThrows(
                ResponseStatusException.class,
                () -> tasks.recordRepairProgress("repair", "bad", "PATCHING", 2));
        assertThrows(
                ResponseStatusException.class,
                () -> tasks.recordRepairProgress("repair", lease, "PATCHING", 0));
        assertThrows(
                ResponseStatusException.class,
                () -> tasks.recordRepairProgress("repair", lease, "PATCHING", 3));
        assertThrows(
                ResponseStatusException.class,
                () -> tasks.recordRepairProgress("repair", lease, "CHECKING", 1));
        tasks.recordRepairProgress("repair", lease, "EXPORTING", 2);
        assertThrows(
                ResponseStatusException.class,
                () -> tasks.recordRepairProgress("repair", lease, "PATCHING", 2));
        tasks.cancel("repair", "alice");
        assertThrows(
                ResponseStatusException.class,
                () -> tasks.recordRepairProgress("repair", lease, "PUBLISHING", 2));
    }

    @Test
    void cloudSettingsStayReadOnlyEvenForAnAdministrator() throws Exception {
        mvc.perform(get("/api/v1/system/status"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.presetMode").value(true));
        for (String group : List.of("model", "exhibit")) {
            String path = "/api/v1/system/admin/integrations/" + group;
            mvc.perform(get(path).with(user("admin")))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.configuredSecrets").isEmpty())
                    .andExpect(jsonPath("$.data.fields.AI_PROXY_API_KEY").doesNotExist())
                    .andExpect(jsonPath("$.data.fields.EXHIBIT_TOKENHUB_KEY").doesNotExist())
                    .andExpect(jsonPath("$.data.revision").value("preset"));
            mvc.perform(
                            put(path)
                                    .with(user("admin"))
                                    .with(csrf())
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content("{\"revision\":\"preset\",\"fields\":{}}"))
                    .andExpect(status().isConflict());
        }
    }

    private ResultActions claim(String runner, List<String> capabilities) throws Exception {
        return mvc.perform(
                post("/internal/harness/tasks/claim")
                        .header("Authorization", HARNESS)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(
                                Values.encode(
                                        Map.of("workerId", runner, "capabilities", capabilities))));
    }

    @Test
    void onlyMatchingRunnerCanClaimAndPublish() throws Exception {
        String id =
                tasks.createPlan(
                        "alice",
                        Map.of(
                                "projectId",
                                "p",
                                "assetVersionId",
                                "v",
                                "goal",
                                "核对",
                                "evidenceSource",
                                "USER_PROVIDED_SUMMARY",
                                "analysisSummary",
                                "用户说明"));
        claim("online", List.of("AGENT_PLAN")).andExpect(status().isNoContent());
        assertEquals("QUEUED", tasks.get(id, "alice").get("status"));
        var response =
                claim("offline", List.of("AGENT_PLAN", "REFERENCE_VISION", "PRESET_V1"))
                        .andExpect(status().isOk())
                        .andExpect(jsonPath("$.data.id").value(id))
                        .andExpect(jsonPath("$.data.payload.presetMode").value(true))
                        .andReturn()
                        .getResponse();
        String lease =
                Values.JSON
                        .readTree(response.getContentAsByteArray())
                        .path("data")
                        .path("leaseToken")
                        .asString();
        var result = new LinkedHashMap<String, Object>();
        result.put("kind", "AGENT_PLAN");
        result.put("status", "DRAFT_REQUIRES_REVIEW");
        result.put("evidenceSource", "USER_PROVIDED_SUMMARY");
        result.put("model", "live-model");
        result.put("harnessVersion", "0.2.3a3");
        result.put("observedToolNames", List.of());
        result.put(
                "draft",
                Map.of(
                        "assetVersionId",
                        "v",
                        "strategy",
                        "manual_review",
                        "parameters",
                        Map.of(),
                        "requiresHumanConfirmation",
                        true,
                        "usesGPU",
                        false,
                        "candidateCount",
                        1,
                        "assumptions",
                        List.of("请先分析网格"),
                        "rationale",
                        "预置演示 · 缺少测量数据"));
        var rejected =
                assertThrows(
                        ResponseStatusException.class, () -> tasks.completePlan(id, lease, result));
        assertEquals(409, rejected.getStatusCode().value());
        result.put("model", IntegrationFiles.PRESET_MODEL);
        tasks.completePlan(id, lease, result);
        assertEquals("COMPLETED", tasks.get(id, "alice").get("status"));
    }

    /** Metadata-only H2 fixture; the Worker independently verifies actual input bytes. */
    private void scan(String id, String project, String hash) {
        String source = id + "-source";
        String working = id + "-work";
        String format = ScanPreset.ARM.equals(hash) ? "obj" : "glb";
        db.update(
                "INSERT INTO assets(id,project_id,name,units,up_axis,status,current_version_id,created_by,created_at,updated_at) VALUES(?,?,?,'m','Y','READY',?,'alice',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",
                id,
                project,
                "Mesh 1221",
                working);
        db.update(
                "INSERT INTO asset_versions(id,asset_id,kind,status,created_at) VALUES(?,?,'SOURCE','READY',CURRENT_TIMESTAMP)",
                source,
                id);
        db.update(
                "INSERT INTO asset_files(id,asset_id,version_id,file_role,original_name,format_name,byte_size,sha256,object_key,published,created_at) VALUES(?,?,?,'source',?,?,300,?,?,TRUE,CURRENT_TIMESTAMP)",
                id + "-file",
                id,
                source,
                "scan." + format,
                format,
                hash,
                "assets/" + project + "/" + id);
        db.update(
                "INSERT INTO asset_versions(id,asset_id,kind,status,source_version_id,analysis_json,created_at) VALUES(?,?,'CANONICAL','READY',?,?,CURRENT_TIMESTAMP)",
                working,
                id,
                source,
                Values.encode(
                        Map.of(
                                "kind",
                                "MESH_ANALYSIS",
                                "assetVersionId",
                                working,
                                "source",
                                Map.of("sha256", hash))));
    }

    private ResultActions assemble(String actor, String fragment, String key) throws Exception {
        return mvc.perform(
                post(ASSEMBLE)
                        .with(user(actor))
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(
                                Values.encode(
                                        fragment == null
                                                ? Map.of("requestId", key)
                                                : Map.of(
                                                        "fragmentAssetId",
                                                        fragment,
                                                        "requestId",
                                                        key))));
    }

    @Test
    void registeredTorsoUsesBuiltinReferenceWithoutASecondUpload() throws Exception {
        scan("torso", "p", ScanPreset.TORSO);
        scan("elsewhere", "other", ScanPreset.ARM);
        String key = UUID.randomUUID().toString();
        mvc.perform(get(ASSEMBLE).with(user("alice")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.builtinReference").value(true))
                .andExpect(jsonPath("$.data.fragments").isEmpty());
        assemble("viewer", null, key).andExpect(status().isForbidden());
        assemble("alice", " ", key).andExpect(status().isBadRequest());
        assemble("alice", null, "bad").andExpect(status().isBadRequest());
        db.update("UPDATE asset_files SET sha256=? WHERE id='torso-file'", "a".repeat(64));
        assemble("alice", null, key).andExpect(status().isConflict());
        db.update("UPDATE asset_files SET sha256=? WHERE id='torso-file'", ScanPreset.TORSO);
        assemble("alice", null, key).andExpect(status().isOk());
        assemble("alice", null, key).andExpect(status().isOk());
        assemble("alice", null, UUID.randomUUID().toString()).andExpect(status().isConflict());
        scan("arm", "p", ScanPreset.ARM);
        assemble("alice", "arm", key).andExpect(status().isConflict());
        assertEquals(1, db.queryForObject("SELECT COUNT(*) FROM task_runs", Integer.class));
        var task = tasks.claim("worker", List.of("ANALYZE_MODEL"));
        var payload = Values.object(task.get("payload"));
        assertEquals(ScanPreset.INPUTS, payload.get("presetAssembly"));
        assertEquals(true, payload.get("builtinReference"));
        assertFalse(payload.containsKey("fragmentAssetId"));
        assertEquals("torso-source", payload.get("derivedFromVersionId"));
    }

    @Test
    void oldAssemblyComparesToItsOwnSourceAfterAnotherUploadAndHonorsSourceAccess()
            throws Exception {
        scan("torso", "p", ScanPreset.TORSO);
        scan("arm", "p", ScanPreset.ARM);
        assemble("alice", "arm", UUID.randomUUID().toString()).andExpect(status().isOk());
        db.update(
                "INSERT INTO asset_versions(id,asset_id,kind,status,source_version_id,task_id,created_at) SELECT 'joined',asset_id,'CANONICAL','READY',version_id,task_id,CURRENT_TIMESTAMP FROM asset_working_actions");
        db.update(
                "INSERT INTO asset_versions(id,asset_id,kind,status,source_version_id,created_at) VALUES('older-result','torso','CANDIDATE','READY','joined',CURRENT_TIMESTAMP)");
        db.update(
                "INSERT INTO asset_versions(id,asset_id,kind,status,created_at) VALUES('latest','torso','SOURCE','READY','2030-12-20 12:00:00')");
        db.update("UPDATE assets SET current_version_id='latest' WHERE id='torso'");
        var path = "/api/v1/assets/torso/studio";
        var compare = path + "?selected=older-result";
        mvc.perform(get(compare).with(user("alice")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.versions[?(@.id=='torso-source')]").isNotEmpty())
                .andExpect(
                        jsonPath(
                                        "$.data.versions[?(@.id=='joined' && @.presetStage=='JOINED' && @.presetSourceVersionId=='torso-source')]")
                                .isNotEmpty());
        mvc.perform(get(path + "/history/versions").with(user("alice")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(6))
                .andExpect(jsonPath("$.data.items[?(@.presetStage=='STAGING')]").isNotEmpty())
                .andExpect(
                        jsonPath(
                                        "$.data.items[?(@.id=='joined' && @.presetStage=='JOINED' && @.presetSourceVersionId=='torso-source')]")
                                .isNotEmpty());
        var rules = Values.object(downloads.get("p", "alice").get("rules"));
        var viewer = Values.object(rules.get("VIEWER"));
        viewer.put("SOURCE", false);
        rules.put("VIEWER", viewer);
        downloads.update("p", Map.of("revision", 0, "rules", rules), "alice");
        mvc.perform(get(compare).with(user("viewer")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.versions[?(@.id=='torso-source')]").isEmpty())
                .andExpect(
                        jsonPath("$.data.versions[?(@.presetSourceVersionId=='torso-source')]")
                                .isEmpty());
        String alias =
                db.queryForObject(
                        "SELECT id FROM asset_files WHERE file_role='canonical'", String.class);
        var denied =
                assertThrows(
                        ResponseStatusException.class,
                        () -> downloads.requireFile(alias, "viewer"));
        assertEquals(403, denied.getStatusCode().value());
    }

    @Test
    void assemblyRequiresVerifiedSourcesFromOneProjectAndQueuesOnlyOnce() throws Exception {
        scan("torso", "p", ScanPreset.TORSO);
        scan("arm", "p", ScanPreset.ARM);
        scan("unrelated", "p", "a".repeat(64));
        scan("elsewhere", "other", ScanPreset.ARM);
        String key = UUID.randomUUID().toString();
        mvc.perform(get(ASSEMBLE).with(user("alice")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.applicable").value(true))
                .andExpect(jsonPath("$.data.fragments.length()").value(1))
                .andExpect(jsonPath("$.data.fragments[0].assetId").value("arm"));
        assemble("viewer", "arm", key).andExpect(status().isForbidden());
        assemble("alice", "elsewhere", key).andExpect(status().isConflict());
        assemble("alice", "unrelated", key).andExpect(status().isConflict());
        db.update("UPDATE asset_files SET sha256=? WHERE id='torso-file'", "a".repeat(64));
        assemble("alice", "arm", key).andExpect(status().isConflict());
        assertEquals(0, db.queryForObject("SELECT COUNT(*) FROM task_runs", Integer.class));
        db.update("UPDATE asset_files SET sha256=? WHERE id='torso-file'", ScanPreset.TORSO);
        var accepted =
                assemble("alice", "arm", key)
                        .andExpect(status().isOk())
                        .andExpect(jsonPath("$.data.status").value("ANALYZING"))
                        .andReturn()
                        .getResponse();
        String taskId =
                Values.JSON
                        .readTree(accepted.getContentAsByteArray())
                        .path("data")
                        .path("taskId")
                        .asString();
        assemble("alice", "arm", key)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.taskId").value(taskId));
        assertEquals(1, db.queryForObject("SELECT COUNT(*) FROM task_runs", Integer.class));
        var task = tasks.claim("worker", List.of("ANALYZE_MODEL"));
        assertEquals(taskId, task.get("id"));
        var payload = Values.object(task.get("payload"));
        assertEquals(ScanPreset.INPUTS, payload.get("presetAssembly"));
        assertEquals("torso-source", payload.get("derivedFromVersionId"));
        assertEquals("arm", payload.get("fragmentAssetId"));
    }

    @Test
    void labelsRequireTheExactPairAndKeepProtectedOpenings() {
        var ids = List.of("B001", "B002", "B003", "B004", "B005", "B006", "B007");
        var analysis = new LinkedHashMap<String, Object>();
        analysis.put("source", Map.of("sha256", ScanPreset.TORSO));
        analysis.put("presetAssembly", ScanPreset.INPUTS);
        analysis.put("boundaryEdgeCount", 70);
        analysis.put("boundaryLoops", ids.stream().map(id -> Map.of("id", id)).toList());
        analysis.put("multiBoundaryPatch", Map.of("eligible", true, "boundaryLoopIds", ids));
        analysis.put("supportedStrategies", List.of("multi_boundary_patch_v1"));
        var result =
                RepairRecognition.classify(
                        analysis,
                        List.of(Map.of("boundaryLoopId", "B002", "role", "OPENING")),
                        true);
        assertEquals("multi_boundary_patch_v1", result.get("strategy"));
        var params = Values.object(result.get("parameters"));
        assertEquals(
                ids.stream().filter(id -> !"B002".equals(id)).toList(),
                params.get("boundaryLoopIds"));
        assertFalse(
                Values.encode(RepairRecognition.classify(analysis, List.of(), false))
                        .contains("PRESET"));
        analysis.put("source", Map.of("sha256", "f".repeat(64)));
        assertFalse(
                Values.encode(RepairRecognition.classify(analysis, List.of(), true))
                        .contains("PRESET"));
    }
}
