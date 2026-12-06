package com.reform.platform.modules.console.service;

import com.reform.platform.common.Values;
import com.reform.platform.modules.auth.service.Access;
import java.net.Proxy;
import java.net.ProxySelector;
import java.net.SocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.ByteBuffer;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.Flow;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/** Authorizes a fixed same-origin read-only console; native credentials stay in its gateway. */
@Service
public class HarnessConsoleService {
    private final Access access;
    private final boolean enabled;
    private final URI health;
    private final HttpClient http;

    public HarnessConsoleService(
            Access access,
            @Value("${app.console.enabled:false}") boolean enabled,
            @Value("${app.console.gateway-url:http://127.0.0.1:8091}") String gatewayUrl) {
        this.access = access;
        this.enabled = enabled;
        URI gateway = URI.create(gatewayUrl);
        if (!"http".equals(gateway.getScheme())
                || gateway.getHost() == null
                || !Set.of("127.0.0.1", "localhost", "::1", "[::1]").contains(gateway.getHost())
                || gateway.getPort() < 1
                || gateway.getPort() > 65535
                || gateway.getUserInfo() != null
                || gateway.getQuery() != null
                || gateway.getFragment() != null
                || !(gateway.getPath().isEmpty() || gateway.getPath().equals("/")))
            throw new IllegalArgumentException(
                    "Harness console gateway must be a loopback HTTP origin");
        health = gateway.resolve("/_health");
        http =
                HttpClient.newBuilder()
                        .connectTimeout(Duration.ofMillis(700))
                        .version(HttpClient.Version.HTTP_1_1)
                        .followRedirects(HttpClient.Redirect.NEVER)
                        .proxy(
                                new ProxySelector() {
                                    public List<Proxy> select(URI uri) {
                                        return List.of(Proxy.NO_PROXY);
                                    }

                                    public void connectFailed(
                                            URI uri,
                                            SocketAddress address,
                                            java.io.IOException error) {}
                                })
                        .build();
    }

    @jakarta.annotation.PreDestroy
    public void close() {
        http.close();
    }

    public Map<String, Object> authorize(String user, String project) {
        checkIdentity(user, project);
        requireEnabled();
        return Map.of(
                "username",
                user,
                "role",
                "ADMIN",
                "projectId",
                project,
                "scope",
                "GLOBAL_ADMIN_DIAGNOSTICS",
                "readOnly",
                true);
    }

    public Map<String, Object> status(String user, String project) {
        checkIdentity(user, project);
        return status(project);
    }

    public Map<String, Object> launch(String user, String project) {
        checkIdentity(user, project);
        requireEnabled();
        var status = status(project);
        if (!Boolean.TRUE.equals(status.get("available")))
            throw new ResponseStatusException(
                    HttpStatus.SERVICE_UNAVAILABLE, "原生Agent只读控制台尚未就绪，请先启动受限Web服务");
        access.audit(user, "AGENT_CONSOLE_OPENED", project);
        return status;
    }

    private void checkIdentity(String user, String project) {
        access.requireAdmin(user);
        if (project == null || !project.matches("[A-Za-z0-9_-]{1,64}"))
            throw Values.bad("请提供有效项目ID");
        access.view(project, user);
    }

    private void requireEnabled() {
        if (!enabled)
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "原生Agent只读控制台尚未启用");
    }

    private Map<String, Object> status(String project) {
        String reason = enabled ? probe() : "NOT_CONFIGURED";
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("enabled", enabled);
        result.put("available", reason.equals("READY"));
        result.put("entryUrl", "/harness-native/" + project + "/");
        result.put("requiresRole", "ADMIN");
        result.put("readOnly", true);
        result.put("scope", "GLOBAL_ADMIN_DIAGNOSTICS");
        result.put("profile", "reform-console");
        result.put("reason", reason);
        return result;
    }

    private String probe() {
        try {
            var request =
                    HttpRequest.newBuilder(health)
                            .GET()
                            .timeout(Duration.ofSeconds(2))
                            .header("Accept", "application/json")
                            .build();
            var response = http.send(request, info -> new SmallBody());
            if (response.statusCode() != 200) return "NOT_CONNECTED";
            var body =
                    Values.object(
                            new String(response.body(), java.nio.charset.StandardCharsets.UTF_8));
            if (!"reform-console".equals(body.get("profile"))
                    || !Boolean.TRUE.equals(body.get("nativeUi"))
                    || !"java-session".equals(body.get("authentication"))
                    || !Boolean.TRUE.equals(body.get("toolsRestricted")))
                return "UNEXPECTED_PROFILE";
            return Boolean.TRUE.equals(body.get("ready")) ? "READY" : "STARTING";
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            return "NOT_CONNECTED";
        } catch (Exception error) {
            return "NOT_CONNECTED";
        }
    }

    /** Bound the local health response as well as its whole-request timeout. */
    private static final class SmallBody implements HttpResponse.BodySubscriber<byte[]> {
        private final HttpResponse.BodySubscriber<byte[]> delegate =
                HttpResponse.BodySubscribers.ofByteArray();
        private Flow.Subscription subscription;
        private long bytes;

        public CompletionStage<byte[]> getBody() {
            return delegate.getBody();
        }

        public void onSubscribe(Flow.Subscription subscription) {
            this.subscription = subscription;
            delegate.onSubscribe(subscription);
        }

        public void onNext(List<ByteBuffer> items) {
            for (var item : items) bytes += item.remaining();
            if (bytes > 8192) {
                subscription.cancel();
                delegate.onError(new java.io.IOException("Console health response too large"));
                return;
            }
            delegate.onNext(items);
        }

        public void onError(Throwable error) {
            delegate.onError(error);
        }

        public void onComplete() {
            delegate.onComplete();
        }
    }
}
