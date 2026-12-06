package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;

import com.reform.platform.modules.reference.mapper.VersionContextMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

/** JDBC compatibility matters for optional reference joins and the immutable snapshot builder. */
@SpringBootTest
@ActiveProfiles("test")
class MapperCompatibilityIntegrationTest {
    @Autowired JdbcTemplate database;
    @Autowired VersionContextMapper contexts;

    @BeforeEach
    void prepareVersionWithoutOptionalContext() {
        TestFixtures.reset(database);
        database.update(
                "INSERT INTO projects(id,owner_username,name,description,created_at) VALUES('mapper-project','alice','Mapper project','',CURRENT_TIMESTAMP)");
        database.update(
                "INSERT INTO assets(id,project_id,name,units,up_axis,status,created_by,created_at,updated_at) VALUES('mapper-asset','mapper-project','Source','mm','Y','READY','alice',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)");
        database.update(
                "INSERT INTO asset_versions(id,asset_id,kind,status,created_at) VALUES('mapper-version','mapper-asset','SOURCE','READY',CURRENT_TIMESTAMP)");
    }

    @Test
    void anAllNullLeftJoinStillReturnsOneMapWithNullColumnEntries() {
        var rows = contexts.snapshotRows("mapper-version");
        assertEquals(1, rows.size());
        var row = rows.getFirst();
        assertNotNull(row, "An existing version must not turn into a null snapshot row");
        assertTrue(row.containsKey("context_revision"));
        assertTrue(row.containsKey("context_selection"));
        assertTrue(row.containsKey("id"));
        assertNull(row.get("context_revision"));
        assertNull(row.get("id"));
        assertFalse(
                row.containsKey("contextRevision"),
                "Legacy internal labels remain underscore-delimited");
    }

    @Test
    void aContextWithoutReferencesKeepsItsRevisionAndNullReferenceFields() {
        database.update(
                "INSERT INTO asset_version_contexts(asset_version_id,asset_id,revision,selection_json,updated_by,updated_at) VALUES('mapper-version','mapper-asset',3,'{}','alice',CURRENT_TIMESTAMP)");
        var row = contexts.snapshotRows("mapper-version").getFirst();
        assertEquals(3, ((Number) row.get("context_revision")).intValue());
        assertEquals("{}", row.get("context_selection"));
        assertTrue(row.containsKey("reference_kind"));
        assertNull(row.get("reference_kind"));
    }
}
