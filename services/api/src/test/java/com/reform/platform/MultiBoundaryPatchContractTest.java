package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;

import com.reform.platform.modules.asset.domain.ModelLimits;
import com.reform.platform.modules.asset.domain.MultiBoundaryPatch;
import com.reform.platform.modules.reference.service.VersionContextService;
import com.reform.platform.modules.upload.dto.UploadCreateRequest;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

class MultiBoundaryPatchContractTest {
    final List<String> ids = List.of("B001", "B003", "B004");
    final Map<String, Object> params =
            Map.of("removeDegenerateFaces", true, "boundaryLoopIds", ids);
    final Map<String, Object> analysis =
            Map.of(
                    "supportedStrategies",
                    List.of(MultiBoundaryPatch.STRATEGY),
                    "multiBoundaryPatch",
                    Map.of("eligible", true, "boundaryLoopIds", ids));

    @Test
    void scopeMustEqualMeasurementAndAllTargetsMustBeApproved() {
        MultiBoundaryPatch.requireEligible(analysis, params);
        assertThrows(
                ResponseStatusException.class,
                () ->
                        MultiBoundaryPatch.requireEligible(
                                analysis,
                                Map.of(
                                        "removeDegenerateFaces",
                                        true,
                                        "boundaryLoopIds",
                                        List.of("B999"))));
        var selections =
                ids.stream().map(id -> Map.of("boundaryLoopId", id, "role", "REPAIR")).toList();
        VersionContextService.validateTarget(
                Map.of("selectionContext", Map.of("selections", selections)), params, analysis);
        assertThrows(
                ResponseStatusException.class,
                () ->
                        VersionContextService.validateTarget(
                                Map.of(
                                        "selectionContext",
                                        Map.of("selections", selections.subList(0, 2))),
                                params,
                                analysis));
        assertThrows(
                ResponseStatusException.class,
                () ->
                        MultiBoundaryPatch.parameterIds(
                                Map.of(
                                        "removeDegenerateFaces",
                                        true,
                                        "boundaryLoopIds",
                                        List.of("B008", "B008"))));
    }

    @Test
    void protectOpeningAndAllowOneRepair() {
        var parameters =
                Map.<String, Object>of(
                        "boundaryLoopIds", List.of("B001"), "removeDegenerateFaces", true);
        var measured =
                Map.<String, Object>of(
                        "supportedStrategies",
                        List.of(MultiBoundaryPatch.STRATEGY),
                        "multiBoundaryPatch",
                        Map.of("eligible", true, "boundaryLoopIds", List.of("B001", "B002")));
        var selections =
                List.of(
                        Map.<String, Object>of("boundaryLoopId", "B001", "role", "REPAIR"),
                        Map.<String, Object>of("boundaryLoopId", "B002", "role", "OPENING"));
        MultiBoundaryPatch.requireSelection(measured, parameters, selections);
        assertThrows(
                ResponseStatusException.class,
                () ->
                        MultiBoundaryPatch.requireSelection(
                                measured, parameters, selections.subList(0, 1)));
        MultiBoundaryPatch.requireProtectedResult(
                Map.of("multiBoundaryPatch", Map.of("preservedOpeningIds", List.of("B002"))),
                Map.of("selections", selections));
        assertThrows(
                ResponseStatusException.class,
                () ->
                        MultiBoundaryPatch.requireProtectedResult(
                                Map.of(), Map.of("selections", selections)));
    }

    @Test
    void publicationRequiresBoundSelectionAndCompleteExportIntersectionCoverage() {
        var topo =
                Map.of(
                        "watertight",
                        true,
                        "consistentWinding",
                        true,
                        "boundaryEdgeCount",
                        0,
                        "nonManifoldEdgeCount",
                        0,
                        "degenerateFaceCount",
                        0,
                        "faceCount",
                        105);
        var local =
                Map.of(
                        "localIntersection",
                        Map.of(
                                "status",
                                "PASS",
                                "intersectionCount",
                                0,
                                "allEligiblePairsChecked",
                                true));
        Map<String, Object> q = new HashMap<>();
        q.put("requiresHumanReview", true);
        q.put("checksPassed", true);
        q.put("observedFacesPreserved", false);
        q.put("observedVerticesMaxDeltaMm", 0.0);
        q.put("hasGroundTruth", false);
        q.put("patchFaceCount", 7);
        q.put("before", Map.of("faceCount", 100));
        q.put("after", topo);
        q.put(
                "multiBoundaryPatch",
                Map.of(
                        "removedDegenerateFaceCount",
                        2,
                        "retainedFacesPreserved",
                        true,
                        "allVerticesPreserved",
                        true,
                        "closedBoundaryLoopIds",
                        ids,
                        "checksPassed",
                        true));
        q.put("localPatchQuality", local);
        q.put(
                "exportRoundtrip",
                Map.of("checksPassed", true, "topology", topo, "localPatchQuality", local));
        MultiBoundaryPatch.requireBoundResult(q, params);
        assertThrows(
                ResponseStatusException.class,
                () ->
                        MultiBoundaryPatch.requireBoundResult(
                                q,
                                Map.of(
                                        "boundaryLoopIds",
                                        List.of("B002", "B003", "B004"),
                                        "removeDegenerateFaces",
                                        true)));
        q.put("exportRoundtrip", Map.of("checksPassed", true, "topology", topo));
        assertThrows(
                ResponseStatusException.class,
                () -> MultiBoundaryPatch.requireBoundResult(q, params));
    }

    @Test
    void chunkSessionsRespectFormatLimits() {
        Map<String, Object> fields =
                new HashMap<>(
                        Map.of(
                                "projectId",
                                "p",
                                "name",
                                "mesh",
                                "filename",
                                "large.glb",
                                "sizeBytes",
                                200L * 1024 * 1024,
                                "sha256",
                                "a".repeat(64),
                                "units",
                                "m",
                                "upAxis",
                                "Y",
                                "idempotencyKey",
                                "size-limit-contract"));
        assertDoesNotThrow(() -> UploadCreateRequest.parse(fields, ModelLimits.MAX_FILE_BYTES));
        for (String format : List.of("glb", "stl", "obj", "zip", "ply")) {
            fields.put("filename", "mesh." + format);
            long limit = (format.equals("glb") || format.equals("stl") ? 256L : 200L) << 20;
            fields.put("sizeBytes", limit);
            assertDoesNotThrow(() -> UploadCreateRequest.parse(fields, ModelLimits.MAX_FILE_BYTES));
            fields.put("sizeBytes", limit + 1);
            assertEquals(
                    413,
                    assertThrows(
                                    ResponseStatusException.class,
                                    () ->
                                            UploadCreateRequest.parse(
                                                    fields, ModelLimits.MAX_FILE_BYTES))
                            .getStatusCode()
                            .value());
        }
    }
}
