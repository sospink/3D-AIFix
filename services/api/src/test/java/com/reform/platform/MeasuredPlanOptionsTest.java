package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;

import com.reform.platform.modules.repair.domain.MeasuredPlanOptions;
import com.reform.platform.modules.repair.domain.RepairRecognition;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class MeasuredPlanOptionsTest {
    @Test
    void measuredCounterpartAndBoundedSurfaceAreVersionAndTargetBound() {
        var plane =
                Map.of("normal", List.of(1, 0, 0), "offsetMm", 0, "source", "measured_candidate");
        var mirror = Map.of("boundaryLoopId", "B001", "symmetryPlane", plane);
        var free =
                Map.of(
                        "boundaryLoopId",
                        "B001",
                        "freeform",
                        Map.of("smoothing", .001, "maxDeviationMm", .1, "targetEdgeMm", 1.));
        var bounds = Map.of("freeform.smoothing", Map.of("min", .0005, "max", .002));
        var eligibility =
                Map.of(
                        "mirror_patch_v1",
                        Map.of(
                                "eligible",
                                false,
                                "parameterCandidates",
                                List.of(Map.of("parameters", mirror))),
                        "freeform_patch_v1",
                        Map.of(
                                "eligible",
                                true,
                                "parameterCandidates",
                                List.of(Map.of("parameters", free, "parameterBounds", bounds))));
        var analysis =
                Map.<String, Object>of(
                        "boundaryLoops",
                        List.of(Map.of("id", "B001", "methodEligibility", eligibility)),
                        "supportedStrategies",
                        List.of("freeform_patch_v1"),
                        "conditionalStrategies",
                        List.of("mirror_patch_v1"));
        var suggestion =
                RepairRecognition.classify(
                        analysis, List.of(Map.of("boundaryLoopId", "B001", "role", "REPAIR")));
        assertTrue(MeasuredPlanOptions.allows(suggestion, "mirror_patch_v1", mirror));
        assertFalse(
                MeasuredPlanOptions.allows(
                        suggestion,
                        "mirror_patch_v1",
                        Map.of(
                                "boundaryLoopId",
                                "B001",
                                "symmetryPlane",
                                Map.of(
                                        "normal",
                                        List.of(0, 1, 0),
                                        "offsetMm",
                                        0,
                                        "source",
                                        "measured_candidate"))));
        assertTrue(
                MeasuredPlanOptions.allows(
                        suggestion,
                        "freeform_patch_v1",
                        Map.of(
                                "boundaryLoopId",
                                "B001",
                                "freeform",
                                Map.of(
                                        "smoothing",
                                        .0015,
                                        "maxDeviationMm",
                                        .1,
                                        "targetEdgeMm",
                                        1))));
        assertFalse(
                MeasuredPlanOptions.allows(
                        suggestion,
                        "freeform_patch_v1",
                        Map.of(
                                "boundaryLoopId",
                                "B001",
                                "freeform",
                                Map.of(
                                        "smoothing",
                                        .01,
                                        "maxDeviationMm",
                                        .1,
                                        "targetEdgeMm",
                                        1))));
        assertFalse(
                MeasuredPlanOptions.allows(
                        suggestion, "freeform_patch_v1", Map.of("boundaryLoopId", "B001")));
    }
}
