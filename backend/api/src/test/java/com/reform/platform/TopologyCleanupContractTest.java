package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;

import com.reform.platform.modules.asset.domain.CandidateQuality;
import com.reform.platform.modules.asset.domain.TopologyCleanup;
import com.reform.platform.modules.reference.service.VersionContextService;
import com.reform.platform.modules.repair.service.RepairPlanService;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.web.server.ResponseStatusException;

@SpringBootTest(classes = {AifixApplication.class, WorkflowIntegrationTest.Storage.class})
@ActiveProfiles("test")
class TopologyCleanupContractTest {
    @Autowired RepairPlanService plans;

    @Test
    void cleanupNeedsMeasuredEligibilityAndExactParameters() {
        var draft =
                Map.<String, Object>of(
                        "strategy",
                        TopologyCleanup.STRATEGY,
                        "requiresHumanConfirmation",
                        true,
                        "usesGPU",
                        false);
        var measured =
                Map.<String, Object>of(
                        "topologyCleanup",
                        Map.of("eligible", true),
                        "supportedStrategies",
                        List.of(TopologyCleanup.STRATEGY),
                        "boundaryLoops",
                        List.of(),
                        "automaticRepairBlockers",
                        List.of("DEGENERATE_FACES_REQUIRE_MANUAL_REVIEW"));
        assertDoesNotThrow(
                () -> plans.validateParameters(draft, TopologyCleanup.PARAMETERS, measured));
        assertThrows(
                ResponseStatusException.class,
                () -> plans.validateParameters(draft, Map.of("boundaryLoopId", "B001"), measured));
        assertThrows(
                ResponseStatusException.class,
                () ->
                        plans.validateParameters(
                                draft,
                                TopologyCleanup.PARAMETERS,
                                Map.of("supportedStrategies", List.of(TopologyCleanup.STRATEGY))));
        var snapshot =
                Map.<String, Object>of(
                        "selectionContext",
                        Map.of(
                                "selections",
                                List.of(Map.of("role", "REPAIR", "boundaryLoopId", "B001"))));
        assertThrows(
                ResponseStatusException.class,
                () ->
                        VersionContextService.validateTarget(
                                snapshot, TopologyCleanup.PARAMETERS, measured));
    }

    @Test
    void outputCountAndIndependentChecksAreMandatory() {
        Map<String, Object> q =
                new HashMap<>(
                        Map.of(
                                "strategy",
                                TopologyCleanup.STRATEGY,
                                "checksPassed",
                                true,
                                "requiresHumanReview",
                                true,
                                "hasGroundTruth",
                                false,
                                "observedFacesPreserved",
                                false,
                                "observedVerticesMaxDeltaMm",
                                0,
                                "patchFaceCount",
                                0,
                                "before",
                                Map.of("faceCount", 17),
                                "after",
                                Map.of("faceCount", 16),
                                "exportRoundtrip",
                                Map.of("checksPassed", true)));
        q.put(
                "topologyCleanup",
                Map.of(
                        "checksPassed",
                        true,
                        "retainedFacesPreserved",
                        true,
                        "allVerticesPreserved",
                        true,
                        "removedFaceCount",
                        1));
        assertDoesNotThrow(() -> CandidateQuality.requireUsable(q));
        q.put("after", Map.of("faceCount", 17));
        assertThrows(ResponseStatusException.class, () -> CandidateQuality.requireUsable(q));
        q.put("after", Map.of("faceCount", 16));
        q.put("exportRoundtrip", Map.of("checksPassed", false));
        assertThrows(ResponseStatusException.class, () -> CandidateQuality.requireUsable(q));
    }
}
