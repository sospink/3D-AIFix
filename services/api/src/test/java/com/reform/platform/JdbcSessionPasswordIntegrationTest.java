package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;

import com.reform.platform.common.Values;
import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;

/** Real HTTP cookies and JDBC-backed sessions catch repository transaction self-locks. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
class JdbcSessionPasswordIntegrationTest {
    @LocalServerPort int port;
    @Autowired JdbcTemplate db;
    @Autowired PasswordEncoder passwords;
    static final String BEFORE = "Current-test-password-123";
    static final String AFTER = "Changed-test-password-123";

    @BeforeEach
    void setup() {
        TestFixtures.reset(db);
        db.update(
                "UPDATE app_users SET password_hash=? WHERE username='bob'",
                passwords.encode(BEFORE));
    }

    HttpClient client() {
        return HttpClient.newBuilder()
                .cookieHandler(new CookieManager(null, CookiePolicy.ACCEPT_ALL))
                .connectTimeout(Duration.ofSeconds(2))
                .build();
    }

    HttpResponse<String> get(HttpClient client, String path) throws Exception {
        return client.send(
                HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path))
                        .timeout(Duration.ofSeconds(4))
                        .GET()
                        .build(),
                HttpResponse.BodyHandlers.ofString());
    }

    HttpResponse<String> post(HttpClient client, String path, String body, String contentType)
            throws Exception {
        var csrf = Values.JSON.readTree(get(client, "/api/v1/auth/csrf").body()).get("data");
        return client.send(
                HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path))
                        .timeout(Duration.ofSeconds(4))
                        .header("Content-Type", contentType)
                        .header(csrf.get("headerName").asText(), csrf.get("token").asText())
                        .POST(HttpRequest.BodyPublishers.ofString(body))
                        .build(),
                HttpResponse.BodyHandlers.ofString());
    }

    void login(HttpClient client, String password) throws Exception {
        assertEquals(
                200,
                post(
                                client,
                                "/api/v1/auth/login",
                                "username=bob&password="
                                        + URLEncoder.encode(password, StandardCharsets.UTF_8),
                                "application/x-www-form-urlencoded")
                        .statusCode());
    }

    @Test
    void changePasswordCommitsBeforeInvalidatingCurrentAndOtherJdbcSessions() throws Exception {
        HttpClient current = client(), other = client();
        login(current, BEFORE);
        login(other, BEFORE);
        assertTrue(
                db.queryForObject(
                                "SELECT COUNT(*) FROM SPRING_SESSION WHERE PRINCIPAL_NAME='bob'",
                                Integer.class)
                        >= 2);
        long started = System.nanoTime();
        assertEquals(
                204,
                post(
                                current,
                                "/api/v1/auth/password",
                                Values.encode(
                                        java.util.Map.of(
                                                "currentPassword", BEFORE, "newPassword", AFTER)),
                                "application/json")
                        .statusCode());
        assertTrue(
                Duration.ofNanos(System.nanoTime() - started).toSeconds() < 4,
                "Password change must not wait for a session row self-lock");
        assertEquals(
                0,
                db.queryForObject(
                        "SELECT COUNT(*) FROM SPRING_SESSION WHERE PRINCIPAL_NAME='bob'",
                        Integer.class));
        assertEquals(401, get(other, "/api/v1/projects").statusCode());
        assertFalse(
                Values.JSON
                        .readTree(get(current, "/api/v1/auth/session").body())
                        .get("data")
                        .get("authenticated")
                        .asBoolean());
        HttpClient replacement = client();
        login(replacement, AFTER);
        assertEquals(200, get(replacement, "/api/v1/projects").statusCode());
        HttpClient oldPassword = client();
        assertEquals(
                401,
                post(
                                oldPassword,
                                "/api/v1/auth/login",
                                "username=bob&password="
                                        + URLEncoder.encode(BEFORE, StandardCharsets.UTF_8),
                                "application/x-www-form-urlencoded")
                        .statusCode());
    }
}
