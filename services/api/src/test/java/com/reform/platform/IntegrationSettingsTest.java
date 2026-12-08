package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.reform.platform.config.IntegrationFiles;
import com.reform.platform.modules.auth.service.Access;
import com.reform.platform.modules.system.service.IntegrationSettingsService;
import java.nio.file.Path;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.context.support.GenericApplicationContext;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.web.server.ResponseStatusException;

class IntegrationSettingsTest {
    @TempDir Path directory;

    @Test
    void saveRedactRejectStaleAndLoadAfterRestart() throws Exception {
        var env = new MockEnvironment().withProperty("AIFIX_SETTINGS_DIR", directory.toString());
        var auth = mock(Access.class);
        var service = new IntegrationSettingsService(auth, env);
        var start = service.get("admin", "storage");
        assertEquals("false", start.fields().get("S3_ENABLED"));
        var edit =
                new IntegrationSettingsService.Change(
                        start.revision(),
                        Map.of(
                                "S3_ENABLED",
                                "true",
                                "S3_ENDPOINT",
                                "http://localhost:9000",
                                "S3_BUCKET",
                                "sample",
                                "S3_ACCESS_KEY",
                                "sample-access",
                                "S3_SECRET_KEY",
                                "sample-secret"));
        var saved = service.save("admin", "storage", edit);
        assertTrue(saved.pending());
        assertFalse(saved.fields().containsKey("S3_SECRET_KEY"));
        assertTrue(saved.configuredSecrets().contains("S3_SECRET_KEY"));
        assertThrows(ResponseStatusException.class, () -> service.save("admin", "storage", edit));
        try (var context = new GenericApplicationContext()) {
            context.setEnvironment(env);
            new IntegrationFiles().initialize(context);
            assertEquals("sample-secret", env.getProperty("S3_SECRET_KEY"));
            assertFalse(service.get("admin", "storage").pending());
        }
        verify(auth, atLeastOnce()).requireAdmin("admin");
    }
}
