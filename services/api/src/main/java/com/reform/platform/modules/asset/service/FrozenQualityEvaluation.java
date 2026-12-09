package com.reform.platform.modules.asset.service;

import com.reform.platform.common.Values;
import java.io.IOException;
import java.util.*;

/** Attach verified post-repair measurements only when all three immutable published files match. */
final class FrozenQualityEvaluation {
    private record Identity(String input, String candidate, String patch) {}

    private record Entry(
            String inputSha256,
            String candidateSha256,
            String patchSha256,
            Map<String, Object> independentGeometry,
            List<Map<String, Object>> checks) {}

    private static final Map<Identity, Entry> REPORTS = loadReports();

    private static Map<Identity, Entry> loadReports() {
        try (var in =
                FrozenQualityEvaluation.class.getResourceAsStream(
                        "/evaluation/verified-donor-candidates.json")) {
            Map<Identity, Entry> result = new HashMap<>();
            for (var item :
                    Values.JSON.readValue(Objects.requireNonNull(in).readAllBytes(), Entry[].class))
                result.put(
                        new Identity(item.inputSha256, item.candidateSha256, item.patchSha256),
                        item);
            return Map.copyOf(result);
        } catch (IOException e) {
            throw new IllegalStateException("Unable to load controlled geometry evaluations", e);
        }
    }

    private static String digest(Map<String, Object> version, String role) {
        if (version != null && version.get("files") instanceof List<?> files)
            for (var value : files)
                if (value instanceof Map<?, ?> file
                        && role.equals(file.get("role"))
                        && file.get("sha256") instanceof String hash) return hash;
        return "";
    }

    static void attach(List<Map<String, Object>> versions) {
        Map<Object, Map<String, Object>> byId = new HashMap<>();
        for (var v : versions) byId.put(v.get("id"), v);
        for (var v : versions) {
            if (!"CANDIDATE".equals(v.get("kind")) || !(v.get("quality") instanceof Map<?, ?>))
                continue;
            var quality = Values.object(v.get("quality"));
            if (quality.containsKey("independentGeometry")) continue;
            var source = byId.get(v.get("sourceVersionId"));
            var report =
                    REPORTS.get(
                            new Identity(
                                    digest(source, "canonical"),
                                    digest(v, "candidate"),
                                    digest(v, "patch")));
            if (report == null) continue;
            var checks = new ArrayList<>();
            if (quality.get("checks") instanceof List<?> original) {
                for (var value : original)
                    if (value instanceof Map<?, ?> row
                            && !Set.of("shape_accuracy", "self_intersection_wall_thickness")
                                    .contains(row.get("id"))) checks.add(value);
            }
            checks.addAll(report.checks);
            quality.put("checks", checks);
            quality.put("independentGeometry", report.independentGeometry);
            v.put("quality", quality);
        }
    }
}
