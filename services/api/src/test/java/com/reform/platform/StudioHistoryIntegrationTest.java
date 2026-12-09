package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;

import com.reform.platform.modules.asset.service.StudioHistoryService;
import java.util.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.web.server.ResponseStatusException;

@SpringBootTest(classes = {AifixApplication.class, WorkflowIntegrationTest.Storage.class})
@ActiveProfiles("test")
class StudioHistoryIntegrationTest {
    @Autowired JdbcTemplate db;
    @Autowired StudioHistoryService studio;

    @Test
    void historyPagesAndSelectedStateStayIndependent() {
        TestFixtures.reset(db);
        db.update(
                "INSERT INTO projects(id,owner_username,name,description,created_at) VALUES('p','alice','历史','',CURRENT_TIMESTAMP)");
        db.update(
                "INSERT INTO assets(id,project_id,name,units,up_axis,status,current_version_id,created_by,created_at,updated_at) VALUES('a','p','测试','m','Y','READY','input','alice',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)");
        db.update(
                "INSERT INTO asset_versions(id,asset_id,kind,status,created_at) VALUES('input','a','CANONICAL','READY',CURRENT_TIMESTAMP)");
        for (int i = 0; i < 12; i++) {
            String id = String.format("v%02d", i), task = "j" + id;
            db.update(
                    "INSERT INTO asset_versions(id,asset_id,kind,status,source_version_id,task_id,created_at) VALUES(?,'a','CANDIDATE','READY','input',?,CURRENT_TIMESTAMP)",
                    id,
                    task);
            db.update(
                    "INSERT INTO task_runs(id,asset_id,owner_username,task_type,input_version_id,payload,status,created_at,updated_at) VALUES(?,'a','alice','REPAIR_MODEL','input','{}','COMPLETED',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",
                    task);
        }
        var first = studio.page("a", "candidates", "", 1, 8, "alice");
        var second = studio.page("a", "candidates", "", 2, 8, "alice");
        assertEquals(12L, first.get("total"));
        assertEquals(8, rows(first, "items").size());
        assertEquals(4, rows(second, "items").size());
        assertTrue(Collections.disjoint(rows(first, "items"), rows(second, "items")));
        var snapshot = studio.snapshot("a", "v01", "", "alice");
        assertEquals(true, snapshot.get("geometryOnly"));
        assertEquals(false, snapshot.get("texturesPreserved"));
        assertTrue(rows(snapshot, "versions").stream().anyMatch(v -> v.get("id").equals("v01")));
        assertTrue(rows(snapshot, "tasks").stream().anyMatch(v -> v.get("id").equals("jv01")));
        assertTrue(rows(snapshot, "versions").size() < 8);
        assertEquals(11L, studio.page("a", "tasks", "jv01", 1, 8, "alice").get("total"));
        assertEquals(0, rows(studio.page("a", "versions", "", 4, 8, "alice"), "items").size());
        assertThrows(
                ResponseStatusException.class, () -> studio.page("a", "tasks", "", 0, 8, "alice"));
        assertThrows(
                ResponseStatusException.class, () -> studio.snapshot("a", "v01", "", "outsider"));
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> rows(Map<String, Object> data, String name) {
        return (List<Map<String, Object>>) data.get(name);
    }
}
