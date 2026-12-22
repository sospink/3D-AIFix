package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class UserAndProjectIntegrationTest {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;

    @BeforeEach
    void setup() {
        TestFixtures.reset(db);
    }

    @Test
    void typedIdentityViewsKeepLegacyPublicFieldsAndNullProjectMetadata() throws Exception {
        var userResponse =
                mvc.perform(get("/api/v1/users/bob").with(user("admin")))
                        .andExpect(status().isOk())
                        .andReturn()
                        .getResponse()
                        .getContentAsString();
        var account =
                com.reform.platform.common.Values.object(
                        com.reform.platform.common.Values.JSON
                                .readValue(userResponse, java.util.Map.class)
                                .get("data"));
        assertEquals(
                java.util.Set.of("username", "displayName", "role", "enabled", "createdAt"),
                account.keySet());
        assertDoesNotThrow(() -> java.time.Instant.parse(account.get("createdAt").toString()));
        db.update(
                "INSERT INTO projects(id,owner_username,name,description,created_at) VALUES('typed-project','alice','Typed project','',CURRENT_TIMESTAMP)");
        var projectResponse =
                mvc.perform(get("/api/v1/projects/typed-project").with(user("alice")))
                        .andExpect(status().isOk())
                        .andReturn()
                        .getResponse()
                        .getContentAsString();
        var project =
                com.reform.platform.common.Values.object(
                        com.reform.platform.common.Values.JSON
                                .readValue(projectResponse, java.util.Map.class)
                                .get("data"));
        assertEquals(
                java.util.Set.of(
                        "id",
                        "ownerUsername",
                        "name",
                        "description",
                        "createdAt",
                        "deleted",
                        "status",
                        "revision",
                        "archivedBy",
                        "archivedAt",
                        "archiveReason",
                        "currentRole"),
                project.keySet());
        assertNull(project.get("archivedAt"));
        assertNull(project.get("archiveReason"));
        mvc.perform(get("/api/v1/projects/typed-project/members").with(user("alice")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].username").value("alice"))
                .andExpect(jsonPath("$.data[0].displayName").exists())
                .andExpect(jsonPath("$.data[0].role").value("OWNER"));
        mvc.perform(get("/api/v1/auth/session"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.authenticated").value(false))
                .andExpect(jsonPath("$.data.username").value(""));
    }

    @Test
    void usersRequireAdminAndNeverExposeHash() throws Exception {
        mvc.perform(get("/api/v1/users").with(user("alice"))).andExpect(status().isForbidden());
        mvc.perform(
                        post("/api/v1/users")
                                .with(user("admin"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        "{\"username\":\"new-user\",\"displayName\":\"测试用户\",\"password\":\"Long-test-password-123\",\"role\":\"MEMBER\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.username").value("new-user"))
                .andExpect(jsonPath("$.data.passwordHash").doesNotExist());
        assertTrue(
                db.queryForObject(
                                "SELECT password_hash FROM app_users WHERE username='new-user'",
                                String.class)
                        .startsWith("$2a$"));
        mvc.perform(get("/api/v1/users?q=测试&page=1&size=5").with(user("admin")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(1))
                .andExpect(jsonPath("$.data.items[0].displayName").value("测试用户"))
                .andExpect(jsonPath("$.data.items[0].passwordHash").doesNotExist());
        mvc.perform(
                        post("/api/v1/users")
                                .with(user("admin"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        "{\"username\":\"new-user\",\"displayName\":\"重复\",\"password\":\"Long-test-password-123\",\"role\":\"MEMBER\"}"))
                .andExpect(status().isConflict());
    }

    @Test
    void partialDisableAndRoleChangeRevokeAccessWhileLastAdminAndOwnerAreProtected()
            throws Exception {
        db.update("UPDATE app_users SET display_name='' WHERE username='admin'");
        mvc.perform(
                        patch("/api/v1/users/bob")
                                .with(user("admin"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"enabled\":false}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.enabled").value(false))
                .andExpect(jsonPath("$.data.role").value("MEMBER"));
        mvc.perform(get("/api/v1/projects").with(user("bob"))).andExpect(status().isUnauthorized());
        mvc.perform(
                        patch("/api/v1/users/bob")
                                .with(user("admin"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"enabled\":true}"))
                .andExpect(status().isOk());
        mvc.perform(
                        patch("/api/v1/users/admin")
                                .with(user("admin"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"enabled\":false}"))
                .andExpect(status().isConflict());
        mvc.perform(delete("/api/v1/users/admin").with(user("admin")).with(csrf()))
                .andExpect(status().isConflict());
        db.update(
                "INSERT INTO projects(id,owner_username,name,description,created_at) VALUES('owned-project','bob','Owned','',CURRENT_TIMESTAMP)");
        mvc.perform(delete("/api/v1/users/bob").with(user("admin")).with(csrf()))
                .andExpect(status().isConflict());
        mvc.perform(
                        patch("/api/v1/users/bob")
                                .with(user("admin"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"displayName\":\"重新命名\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.role").value("MEMBER"))
                .andExpect(jsonPath("$.data.enabled").value(true));
    }

    @Test
    void passwordResetIsValidatedAndOldPasswordCannotAuthenticate() throws Exception {
        mvc.perform(
                        post("/api/v1/users/bob/reset-password")
                                .with(user("admin"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"password\":\"short\"}"))
                .andExpect(status().isBadRequest());
        mvc.perform(
                        post("/api/v1/users/bob/reset-password")
                                .with(user("admin"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"password\":\"Reset-long-password-123\"}"))
                .andExpect(status().isNoContent());
        mvc.perform(
                        post("/api/v1/auth/login")
                                .with(csrf())
                                .param("username", "bob")
                                .param("password", "Reset-long-password-123"))
                .andExpect(status().isOk());
        mvc.perform(
                        post("/api/v1/auth/password")
                                .with(user("bob"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        "{\"currentPassword\":\"wrong\",\"newPassword\":\"Changed-long-password-123\"}"))
                .andExpect(status().isBadRequest());
        mvc.perform(
                        post("/api/v1/auth/password")
                                .with(user("bob"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        "{\"currentPassword\":\"Reset-long-password-123\",\"newPassword\":\"Changed-long-password-123\"}"))
                .andExpect(status().isNoContent());
        mvc.perform(
                        post("/api/v1/auth/login")
                                .with(csrf())
                                .param("username", "bob")
                                .param("password", "Reset-long-password-123"))
                .andExpect(status().isUnauthorized());
        mvc.perform(
                        post("/api/v1/auth/login")
                                .with(csrf())
                                .param("username", "bob")
                                .param("password", "Changed-long-password-123"))
                .andExpect(status().isOk());
    }

    @Test
    void memberManagementEnforcesProjectOwnerAndReadOnlyMembers() throws Exception {
        db.update(
                "INSERT INTO projects(id,owner_username,name,description,created_at) VALUES('p','alice','Member project','',CURRENT_TIMESTAMP)");
        mvc.perform(
                        put("/api/v1/projects/p/members/viewer")
                                .with(user("alice"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"role\":\"VIEWER\"}"))
                .andExpect(status().isOk());
        mvc.perform(get("/api/v1/projects/p").with(user("viewer")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.currentRole").value("VIEWER"));
        mvc.perform(get("/api/v1/projects").with(user("viewer")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(1));
        mvc.perform(
                        patch("/api/v1/projects/p")
                                .with(user("viewer"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"name\":\"change\",\"description\":\"\"}"))
                .andExpect(status().isForbidden());
        mvc.perform(
                        put("/api/v1/projects/p/members/bob")
                                .with(user("viewer"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"role\":\"EDITOR\"}"))
                .andExpect(status().isForbidden());
        mvc.perform(delete("/api/v1/projects/p/members/alice").with(user("alice")).with(csrf()))
                .andExpect(status().isConflict());
        mvc.perform(delete("/api/v1/projects/p/members/viewer").with(user("alice")).with(csrf()))
                .andExpect(status().isNoContent());
        mvc.perform(get("/api/v1/projects/p").with(user("viewer")))
                .andExpect(status().isNotFound());
    }

    @Test
    void loginFailuresAreThrottledWithoutUsernameDisclosure() throws Exception {
        for (int i = 0; i < 5; i++)
            mvc.perform(
                            post("/api/v1/auth/login")
                                    .with(csrf())
                                    .param("username", "unknown-throttle")
                                    .param("password", "wrong"))
                    .andExpect(status().isUnauthorized());
        mvc.perform(
                        post("/api/v1/auth/login")
                                .with(csrf())
                                .param("username", "unknown-throttle")
                                .param("password", "wrong"))
                .andExpect(status().isTooManyRequests());
    }

    @Test
    void paginationAndUnknownRoleAreRejected() throws Exception {
        mvc.perform(get("/api/v1/users?page=0").with(user("admin")))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/users?size=101").with(user("admin")))
                .andExpect(status().isBadRequest());
        mvc.perform(
                        patch("/api/v1/users/bob")
                                .with(user("admin"))
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"role\":\"OWNER\"}"))
                .andExpect(status().isBadRequest());
    }
}
