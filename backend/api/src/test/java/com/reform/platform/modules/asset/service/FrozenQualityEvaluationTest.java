package com.reform.platform.modules.asset.service;

import static org.junit.jupiter.api.Assertions.*;

import java.util.*;
import org.junit.jupiter.api.Test;

class FrozenQualityEvaluationTest {
    static final String INPUT = "ab67c0062cc7256fd5b6eb361131be901f6150cd6cab814c128c94107b79e873",
            CANDIDATE = "59968b8b431e83ba31bb218dae0c2611dbfe3b0c9824d5c6ac9dc847d092a519",
            PATCH = "b62dfa005a9244a78b6e02dcedbca8954089415d1c06932cbb13e24e3255bead";

    @Test
    void exactImmutableFilesRequiredAndOriginalReportNotMutated() {
        for (String changed : List.of("input", "candidate", "patch", "none")) {
            var baseline = Map.of("shapeAccuracy", "NOT_EVALUATED");
            Map<String, Object> src =
                    Map.of(
                            "id",
                            "source-id",
                            "files",
                            List.of(
                                    Map.of(
                                            "role",
                                            "canonical",
                                            "sha256",
                                            changed.equals("input") ? "other" : INPUT)));
            Map<String, Object> v =
                    new HashMap<>(
                            Map.of(
                                    "id",
                                    "candidate-id",
                                    "kind",
                                    "CANDIDATE",
                                    "sourceVersionId",
                                    "source-id",
                                    "quality",
                                    baseline,
                                    "files",
                                    List.of(
                                            Map.of(
                                                    "role",
                                                    "candidate",
                                                    "sha256",
                                                    changed.equals("candidate")
                                                            ? "other"
                                                            : CANDIDATE),
                                            Map.of(
                                                    "role",
                                                    "patch",
                                                    "sha256",
                                                    changed.equals("patch") ? "other" : PATCH))));
            FrozenQualityEvaluation.attach(List.of(src, v));
            assertEquals(
                    changed.equals("none"),
                    ((Map<?, ?>) v.get("quality")).containsKey("independentGeometry"));
            assertEquals(Map.of("shapeAccuracy", "NOT_EVALUATED"), baseline);
        }
    }
}
