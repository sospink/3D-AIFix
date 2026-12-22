package com.reform.platform.modules.exhibit.service;

import com.reform.platform.common.Values;
import com.reform.platform.modules.exhibit.domain.ExhibitScene;
import jakarta.annotation.PreDestroy;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

@Component
public class ExhibitProvider {
    private static final String TOKENHUB = "https://tokenhub.tencentmaas.com";
    private static final String SCENE_SCHEMA =
            """
        Design a 3D scene in metres for a 1.5m exhibit walking from z=1.4 to z=-1.4.
        Keep |x|<1.0 free, including rotated footprints. Place at least three objects at |x|>=2.5.
        Return only JSON with title, sky/light/floor (hex #rrggbb), roughness (0..1), objects (1..30).
        Each object has type (wall, bamboo, rock, lantern, bench, puddle, column), x,z (-6..6),
        width,depth (0.05..4), height (0.001..0.05 for puddles, 0.05..4 otherwise),
        yaw (-180..180) and color (#rrggbb). Use puddles for rain and columns for pillars.
        Use plausible dimensions and harmonious colours. Exclude URLs, code and commentary.
        """;
    private static final Set<String> THREE_D = Set.of("TEXTURE", "MOTION");
    private final HttpClient http =
            HttpClient.newBuilder()
                    .followRedirects(HttpClient.Redirect.NEVER)
                    .connectTimeout(Duration.ofSeconds(12))
                    .build();
    private final ExhibitCloudSettings settings;
    private final ScheduledExecutorService deadlines =
            Executors.newSingleThreadScheduledExecutor(
                    Thread.ofPlatform().daemon().name("exhibit-read-deadline").factory());

    public record Answer(String providerId, String receipt, ExhibitScene scene) {}

    public ExhibitProvider(ExhibitCloudSettings settings) {
        this.settings = settings;
    }

    @PreDestroy
    void close() {
        deadlines.shutdownNow();
    }

    private ScheduledFuture<?> deadline(InputStream stream, int seconds) {
        return deadlines.schedule(
                () -> {
                    try {
                        stream.close();
                    } catch (IOException ignored) {
                    }
                },
                seconds,
                TimeUnit.SECONDS);
    }

    private String request(String endpoint, Object body, String token)
            throws IOException, InterruptedException {
        settings.requireCloud();
        var req =
                HttpRequest.newBuilder(URI.create(endpoint))
                        .timeout(Duration.ofSeconds(180))
                        .header("Authorization", "Bearer " + token)
                        .header("Content-Type", "application/json")
                        .POST(HttpRequest.BodyPublishers.ofString(Values.encode(body)))
                        .build();
        var response = http.send(req, HttpResponse.BodyHandlers.ofInputStream());
        var timeout = deadline(response.body(), 90);
        try (var stream = response.body()) {
            if (response.statusCode() / 100 != 2) {
                if (response.statusCode() == 429)
                    throw new ExhibitCloudException("PROVIDER_RATE_LIMITED", true);
                String code = "HTTP_" + response.statusCode();
                try {
                    code =
                            Values.JSON
                                    .readTree(stream.readNBytes(16384))
                                    .path("error")
                                    .path("code")
                                    .asString(code);
                } catch (RuntimeException ignored) {
                }
                throw new ExhibitCloudException(
                        ExhibitCloudException.code(code), response.statusCode() >= 500);
            }
            byte[] bytes = readLimited(stream, 2 * 1024 * 1024);
            return new String(bytes, java.nio.charset.StandardCharsets.UTF_8);
        } finally {
            timeout.cancel(false);
        }
    }

    static byte[] readLimited(InputStream in, int max) throws IOException {
        byte[] bytes = in.readNBytes(max + 1);
        if (bytes.length == 0 || bytes.length > max)
            throw new ExhibitCloudException("INVALID_RESPONSE_SIZE", false);
        return bytes;
    }

    private String tencent(String path, Object body) throws IOException, InterruptedException {
        return request(TOKENHUB + path, body, settings.require("EXHIBIT_TOKENHUB_KEY"));
    }

    public Answer submit(
            String kind, String prompt, byte[] ref, String sourceUrl, String referenceUrl)
            throws IOException, InterruptedException {
        if (THREE_D.contains(kind)) {
            var payload = new HashMap<String, Object>();
            payload.put("model", model(kind));
            if (kind.equals("TEXTURE")) {
                payload.put("file_3d", Map.of("url", sourceUrl));
                payload.put("image", Map.of("url", referenceUrl));
                payload.put("keep_uv", false);
                payload.put("enable_pbr", true);
                payload.put("seam_less", true);
                payload.put("texture_resolution", "2k");
            } else payload.put("prompt", prompt);
            var response = Values.JSON.readTree(tencent("/v1/api/3d/submit", payload));
            String id = response.path("id").asString("");
            if (!id.matches("[A-Za-z0-9_-]{1,240}"))
                throw new IOException("Missing provider task receipt");
            return new Answer(id, null, null);
        }
        if (kind.equals("SCENE")) return scene(prompt);
        var content =
                List.of(
                        Map.of(
                                "type",
                                "image_url",
                                "image_url",
                                Map.of(
                                        "url",
                                        "data:"
                                                + imageType(ref)
                                                + ";base64,"
                                                + Base64.getEncoder().encodeToString(ref))),
                        Map.of("type", "text", "text", prompt));
        var payload =
                Map.of(
                        "model",
                        "hy-image-v3.5-preview",
                        "size",
                        "1024x1024",
                        "messages",
                        List.of(Map.of("role", "user", "content", content)));
        String raw = tencent("/v1/wand/hunyuan-image/v35-generation", payload);
        var frames =
                raw.stripLeading().startsWith("{")
                        ? List.of(raw)
                        : raw.lines()
                                .filter(l -> l.startsWith("data:"))
                                .map(l -> l.substring(5).strip())
                                .filter(l -> l.startsWith("{"))
                                .toList();
        for (var frame : frames) {
            var json = Values.JSON.readTree(frame);
            for (var choice : json.path("choices")) {
                var url = choice.path("delta").path("image").path("url").asString("");
                if (!url.isBlank())
                    return new Answer(
                            json.path("id").asString(null), allowedUrl(url).toString(), null);
            }
        }
        throw new IOException("Missing provider image receipt");
    }

    static String imageType(byte[] ref) {
        return ref != null && ref.length > 0 && ref[0] == (byte) 0x89 ? "image/png" : "image/jpeg";
    }

    static String model(String kind) {
        return kind.equals("TEXTURE") ? "hy-3d-texture-3.6" : "hy-3d-motion";
    }

    private Answer scene(String prompt) throws IOException, InterruptedException {
        String model = settings.require("AI_PROXY_MODEL");
        var messages =
                List.of(
                        Map.of("role", "system", "content", SCENE_SCHEMA),
                        Map.of("role", "user", "content", prompt));
        String route =
                settings.require("AI_PROXY_BASE_URL").replaceAll("/+$", "") + "/chat/completions";
        var response =
                Values.JSON.readTree(
                        request(
                                route,
                                Map.of("model", model, "messages", messages),
                                settings.require("AI_PROXY_API_KEY")));
        String text = response.path("choices").path(0).path("message").path("content").asString("");
        var first = text.indexOf('{');
        var last = text.lastIndexOf('}');
        if (first < 0 || last <= first)
            throw new ExhibitCloudException("INVALID_SCENE_LAYOUT", false);
        try {
            var result = Values.JSON.readValue(text.substring(first, last + 1), ExhibitScene.class);
            String id = response.path("id").asString(null);
            return new Answer(
                    id,
                    null,
                    ExhibitScene.validate(
                            new ExhibitScene(
                                    result.title(),
                                    result.sky(),
                                    result.light(),
                                    result.floor(),
                                    result.roughness(),
                                    result.objects(),
                                    prompt,
                                    model,
                                    id)));
        } catch (RuntimeException e) {
            throw new ExhibitCloudException("INVALID_SCENE_LAYOUT", false);
        }
    }

    public Answer query(String kind, String id) throws IOException, InterruptedException {
        var r =
                Values.JSON.readTree(
                        tencent("/v1/api/3d/query", Map.of("model", model(kind), "id", id)));
        String status = r.path("status").asString("");
        if (Set.of("in_progress", "queued", "pending").contains(status))
            return new Answer(id, null, null);
        if (!status.equals("completed"))
            throw new ExhibitCloudException(
                    "PROVIDER_" + ExhibitCloudException.code(status).toUpperCase(Locale.ROOT),
                    false);
        String needed = kind.equals("TEXTURE") ? "glb" : "fbx";
        for (JsonNode f : r.path("data"))
            if (needed.equalsIgnoreCase(f.path("type").asString("")))
                return new Answer(id, allowedUrl(f.path("url").asString("")).toString(), null);
        throw new ExhibitCloudException("PROVIDER_OUTPUT_MISSING", false);
    }

    static URI allowedUrl(String url) {
        try {
            var uri = URI.create(url.replaceFirst("^http://", "https://"));
            var h = uri.getHost();
            if (!"https".equals(uri.getScheme())
                    || h == null
                    || uri.getUserInfo() != null
                    || uri.getPort() > 0
                    || !(h.endsWith(".myqcloud.com")
                            || h.endsWith(".tencentcos.cn")
                            || h.endsWith(".tencentcos.com")
                            || h.endsWith(".tencentcloudapi.com")))
                throw new IllegalArgumentException();
            return uri;
        } catch (RuntimeException e) {
            throw new ExhibitCloudException("UNSUPPORTED_PROVIDER_URL", false);
        }
    }

    public byte[] download(String url, int limit) throws IOException, InterruptedException {
        settings.requireCloud();
        var req =
                HttpRequest.newBuilder(allowedUrl(url))
                        .timeout(Duration.ofSeconds(120))
                        .GET()
                        .build();
        var response = http.send(req, HttpResponse.BodyHandlers.ofInputStream());
        var timeout = deadline(response.body(), 120);
        try (var stream = response.body()) {
            if (response.statusCode() != 200)
                throw new ExhibitCloudException("TRANSFER_HTTP_" + response.statusCode(), true);
            return readLimited(stream, limit);
        } finally {
            timeout.cancel(false);
        }
    }
}
