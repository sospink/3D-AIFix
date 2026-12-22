package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.reform.platform.config.CompatibleModel;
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
    void compatibleModelRetainsEndpointAndRequiresExplicitKeyWhenDestinationChanges()
            throws Exception {
        var env =
                new MockEnvironment()
                        .withProperty("AIFIX_SETTINGS_DIR", directory.toString())
                        .withProperty("DEEPSEEK_API_KEY", "old-direct-secret")
                        .withProperty("DEEPSEEK_BASE_URL", "https://api.deepseek.com/anthropic")
                        .withProperty("app.harness-token", "z".repeat(40));
        var service = new IntegrationSettingsService(mock(Access.class), env);
        var initial = service.get("admin", "model");
        assertEquals(CompatibleModel.ENDPOINT, initial.fields().get("AI_PROXY_BASE_URL"));
        assertEquals(CompatibleModel.MODEL, initial.fields().get("AI_PROXY_MODEL"));
        assertTrue(initial.configuredSecrets().isEmpty());
        var custom =
                Map.of(
                        "AI_PROXY_BASE_URL",
                        "https://custom.example/v1",
                        "AI_PROXY_MODEL",
                        "my-model",
                        "AI_PROXY_API_KEY",
                        "custom-secret",
                        "HARNESS_ENABLED",
                        "true");
        var current =
                service.save(
                        "admin",
                        "model",
                        new IntegrationSettingsService.Change(initial.revision(), custom));
        assertFalse(current.fields().containsValue("custom-secret"));
        assertEquals(java.util.Set.of("AI_PROXY_API_KEY"), current.configuredSecrets());
        assertThrows(
                ResponseStatusException.class,
                () ->
                        service.save(
                                "admin",
                                "model",
                                new IntegrationSettingsService.Change(
                                        current.revision(),
                                        Map.of("AI_PROXY_BASE_URL", CompatibleModel.ENDPOINT))));
        try (var ctx = new GenericApplicationContext()) {
            ctx.setEnvironment(env);
            new IntegrationFiles().initialize(ctx);
            assertEquals("proxy", env.getProperty("HARNESS_PROVIDER"));
            custom.forEach((key, value) -> assertEquals(value, env.getProperty(key)));
            assertFalse(service.get("admin", "model").pending());
        }
        var replacement =
                service.save(
                        "admin",
                        "model",
                        new IntegrationSettingsService.Change(
                                current.revision(),
                                Map.of(
                                        "AI_PROXY_BASE_URL",
                                        CompatibleModel.ENDPOINT,
                                        "AI_PROXY_API_KEY",
                                        "tokenhub-test")));
        assertEquals(CompatibleModel.ENDPOINT, replacement.fields().get("AI_PROXY_BASE_URL"));
        assertEquals(
                "tokenhub-test", IntegrationFiles.read(directory, "model").get("AI_PROXY_API_KEY"));
    }

    @Test
    void legacyPersistedAndEnvironmentCredentialsCannotCrossEndpoints() throws Exception {
        var env =
                new MockEnvironment()
                        .withProperty("AIFIX_SETTINGS_DIR", directory.toString())
                        .withProperty("AI_PROXY_BASE_URL", "https://old.example/v1")
                        .withProperty("AI_PROXY_API_KEY", "old-secret");
        IntegrationFiles.write(
                directory,
                "model",
                Map.of(
                        "HARNESS_PROVIDER",
                        "deepseek",
                        "DEEPSEEK_API_KEY",
                        "direct-secret",
                        "AI_PROXY_BASE_URL",
                        CompatibleModel.ENDPOINT));
        var service = new IntegrationSettingsService(mock(Access.class), env);
        assertTrue(service.get("admin", "model").configuredSecrets().isEmpty());
        try (var ctx = new GenericApplicationContext()) {
            ctx.setEnvironment(env);
            new IntegrationFiles().initialize(ctx);
            assertEquals("", env.getProperty("AI_PROXY_API_KEY"));
            assertEquals(CompatibleModel.ENDPOINT, env.getProperty("AI_PROXY_BASE_URL"));
        }
    }

    @Test
    void exhibitSettingsRedactAllThreeCredentialsAndRejectIneffectiveLimits() throws Exception {
        var env = new MockEnvironment().withProperty("AIFIX_SETTINGS_DIR", directory.toString());
        var service = new IntegrationSettingsService(mock(Access.class), env);
        var secrets =
                Map.of(
                        "EXHIBIT_TOKENHUB_KEY", "token-test",
                        "EXHIBIT_COS_ACCESS_KEY", "access-test",
                        "EXHIBIT_COS_SECRET_KEY", "secret-test");
        var fields = new java.util.HashMap<>(secrets);
        fields.put("EXHIBIT_ENABLED", "true");
        fields.put("EXHIBIT_PROJECTS", "996b10d1-cbfa-4e95-ad20-90eb89b05659");
        fields.put("EXHIBIT_DAILY_LIMIT", "10");
        var result =
                service.save(
                        "admin",
                        "exhibit",
                        new IntegrationSettingsService.Change("initial", fields));
        assertEquals(secrets.keySet(), result.configuredSecrets());
        for (var key : secrets.keySet()) assertFalse(result.fields().containsKey(key));
        assertFalse(result.fields().containsKey("EXHIBIT_DAILY_LIMIT"));
        assertFalse(result.fields().containsKey("EXHIBIT_PROJECTS"));
        var file = directory.resolve("exhibit/exhibit.json");
        var saved = new java.util.HashMap<>(IntegrationFiles.read(directory, "exhibit"));
        saved.put("EXHIBIT_DAILY_LIMIT", "10");
        saved.put("EXHIBIT_PROJECTS", "historical-project");
        IntegrationFiles.write(directory, "exhibit", saved);
        var legacy = service.get("admin", "exhibit");
        assertFalse(legacy.fields().containsKey("EXHIBIT_DAILY_LIMIT"));
        var updated =
                service.save(
                        "admin",
                        "exhibit",
                        new IntegrationSettingsService.Change(
                                legacy.revision(),
                                Map.of("EXHIBIT_CONCURRENCY", "2", "EXHIBIT_DAILY_LIMIT", "10")));
        assertEquals(secrets.keySet(), updated.configuredSecrets());
        assertFalse(java.nio.file.Files.readString(file).contains("EXHIBIT_DAILY_LIMIT"));
        assertFalse(java.nio.file.Files.readString(file).contains("EXHIBIT_PROJECTS"));
        for (var item : secrets.entrySet())
            assertEquals(
                    item.getValue(),
                    IntegrationFiles.read(directory, "exhibit").get(item.getKey()));
    }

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
