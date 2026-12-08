package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;

import com.reform.platform.modules.asset.domain.CandidateQuality;
import com.reform.platform.modules.reference.service.VersionContextService;
import com.reform.platform.modules.repair.service.RepairPlanService;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.web.server.ResponseStatusException;

@SpringBootTest(classes = {AifixApplication.class, WorkflowIntegrationTest.Storage.class})
@ActiveProfiles("test")
class LocalSymmetryScopeIntegrationTest {
    @Autowired RepairPlanService plans;

    Map<String, Object> parameters() {
        return new LinkedHashMap<>(
                Map.of(
                        "boundaryLoopId",
                        "B001",
                        "reconstructionMode",
                        "RESEARCH_HYPOTHESIS",
                        "symmetryPlane",
                        Map.of(
                                "normal",
                                List.of(1, 0, 0),
                                "offsetMm",
                                0,
                                "source",
                                "user_confirmed"),
                        "localSymmetry",
                        Map.of("seamGapMm", .5, "transitionMm", 6, "collarTension", 1)));
    }

    Map<String, Object> analysis() {
        return Map.of(
                "conditionalStrategies",
                List.of("local_symmetry_patch_v1"),
                "boundaryLoops",
                List.of(Map.of("id", "B001"), Map.of("id", "B002")));
    }

    Map<String, Object> draft() {
        return Map.of(
                "strategy",
                "local_symmetry_patch_v1",
                "requiresHumanConfirmation",
                true,
                "usesGPU",
                false);
    }

    @Test
    void validatesExplicitResearchPriorAndPreservesOtherOpenings() {
        assertDoesNotThrow(() -> plans.validateParameters(draft(), parameters(), analysis()));
        var snapshot =
                Map.<String, Object>of(
                        "selectionContext",
                        Map.of(
                                "selections",
                                List.of(
                                        Map.of("boundaryLoopId", "B001", "role", "REPAIR"),
                                        Map.of("boundaryLoopId", "B002", "role", "OPENING"))),
                        "references",
                        List.of());
        assertDoesNotThrow(
                () -> VersionContextService.validateTarget(snapshot, parameters(), analysis()));
        var changed = parameters();
        changed.put("boundaryLoopId", "B002");
        assertThrows(
                ResponseStatusException.class,
                () -> VersionContextService.validateTarget(snapshot, changed, analysis()));
    }

    @Test
    void donorRegionMustBeExplicitAndBounded() {
        var values = parameters();
        values.put(
                "donorRegion",
                Map.of(
                        "source",
                        "user_confirmed",
                        "centerMm",
                        List.of(-24, 0, 0),
                        "radiusMm",
                        1.5));
        assertDoesNotThrow(() -> plans.validateParameters(draft(), values, analysis()));
        for (var radius : List.of(0, -1, 1001, Double.NaN)) {
            values.put(
                    "donorRegion",
                    Map.of(
                            "source",
                            "user_confirmed",
                            "centerMm",
                            List.of(-24, 0, 0),
                            "radiusMm",
                            radius));
            assertThrows(
                    ResponseStatusException.class,
                    () -> plans.validateParameters(draft(), values, analysis()));
        }
    }

    @Test
    void rejectsWrongScopeUnknownFieldsUnavailableMethodsAndUnboundedNumbers() {
        for (var changes :
                List.of(
                        Map.<String, Object>of("reconstructionMode", "PRECISE_ORIGINAL"),
                        Map.<String, Object>of("boundaryLoopId", "B999"),
                        Map.<String, Object>of("script", "anything"),
                        Map.<String, Object>of("localSymmetry", Map.of("seamGapMm", 3)),
                        Map.<String, Object>of("localSymmetry", Map.of("collarTension", true)),
                        Map.<String, Object>of(
                                "symmetryPlane",
                                Map.of(
                                        "normal",
                                        List.of(2, 0, 0),
                                        "offsetMm",
                                        0,
                                        "source",
                                        "user_confirmed")))) {
            var params = parameters();
            params.putAll(changes);
            assertThrows(
                    ResponseStatusException.class,
                    () -> plans.validateParameters(draft(), params, analysis()));
        }
        assertThrows(
                ResponseStatusException.class,
                () ->
                        plans.validateParameters(
                                draft(), parameters(), Map.of("conditionalStrategies", List.of())));
        var incomplete = parameters();
        incomplete.remove("reconstructionMode");
        assertThrows(
                ResponseStatusException.class,
                () -> plans.validateParameters(draft(), incomplete, analysis()));
    }

    Map<String, Object> quality() {
        var local = Map.of("localIntersection", Map.of("status", "PASS"));
        Map<String, Object> q = new LinkedHashMap<>();
        q.put("strategy", "local_symmetry_patch_v1");
        q.put("reconstructionMode", "RESEARCH_HYPOTHESIS");
        q.put("fit", Map.of("reconstructionMode", "RESEARCH_HYPOTHESIS"));
        q.put("shapeAccuracy", "NOT_EVALUATED");
        q.put("localPatchQuality", local);
        q.put("exportRoundtrip", Map.of("checksPassed", true, "localPatchQuality", local));
        q.put("requiresHumanReview", true);
        q.put("hasGroundTruth", false);
        q.put("checksPassed", true);
        q.put("observedFacesPreserved", true);
        q.put("observedVerticesMaxDeltaMm", 0);
        q.put("patchFaceCount", 1);
        q.put(
                "checks",
                List.of(
                                "observed_geometry_preserved",
                                "boundary_reduced",
                                "nonmanifold_and_winding")
                        .stream()
                        .map(id -> Map.of("id", id, "status", "PASS"))
                        .toList());
        return q;
    }

    @Test
    void researchArchiveStillRequiresFullLocalAndExportGatesWithoutClaimingPrecision() {
        assertDoesNotThrow(() -> CandidateQuality.requireUsable(quality()));
        for (var changes :
                List.of(
                        Map.<String, Object>of("reconstructionMode", "PRECISE"),
                        Map.<String, Object>of("shapeAccuracy", "VERIFIED"),
                        Map.<String, Object>of(
                                "localPatchQuality",
                                Map.of("localIntersection", Map.of("status", "INCOMPLETE"))),
                        Map.<String, Object>of("exportRoundtrip", Map.of("checksPassed", false)))) {
            var q = quality();
            q.putAll(changes);
            assertThrows(ResponseStatusException.class, () -> CandidateQuality.requireUsable(q));
        }
    }
}
