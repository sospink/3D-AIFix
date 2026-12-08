package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;

import com.reform.platform.modules.reference.service.VersionContextService;
import com.reform.platform.modules.repair.service.RepairPlanService;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.web.server.ResponseStatusException;

@SpringBootTest(classes = {AifixApplication.class, WorkflowIntegrationTest.Storage.class})
@AutoConfigureMockMvc
@ActiveProfiles("test")
class RadialScopeIntegrationTest {
    @Autowired RepairPlanService plans;

    private static final List<String> PAIR = List.of("B001", "B002");

    private static Map<String, Object> analysis(boolean eligible) {
        return Map.of(
                "supportedStrategies", List.of("radial_shell_patch_v1"),
                "boundaryLoops",
                        PAIR.stream()
                                .map(
                                        id ->
                                                Map.of(
                                                        "id",
                                                        id,
                                                        "methodEligibility",
                                                        Map.of(
                                                                "radial_shell_patch_v1",
                                                                Map.of(
                                                                        "eligible",
                                                                        eligible,
                                                                        "boundaryLoopIds",
                                                                        PAIR))))
                                .toList());
    }

    private static Map<String, Object> draft() {
        return Map.of(
                "strategy",
                "radial_shell_patch_v1",
                "requiresHumanConfirmation",
                true,
                "usesGPU",
                false);
    }

    @Test
    void requiresExactMeasuredPairAndNoExtraParameters() {
        assertDoesNotThrow(
                () ->
                        plans.validateParameters(
                                draft(), Map.of("boundaryLoopIds", PAIR), analysis(true)));
        for (Object ids :
                List.of(
                        List.of("B001"),
                        List.of("B001", "B001"),
                        List.of("B001", "B999"),
                        List.of("B001", 2)))
            assertThrows(
                    ResponseStatusException.class,
                    () ->
                            plans.validateParameters(
                                    draft(), Map.of("boundaryLoopIds", ids), analysis(true)));
        assertThrows(
                ResponseStatusException.class,
                () ->
                        plans.validateParameters(
                                draft(), Map.of("boundaryLoopIds", PAIR), analysis(false)));
        assertThrows(
                ResponseStatusException.class,
                () ->
                        plans.validateParameters(
                                draft(),
                                Map.of("boundaryLoopIds", PAIR, "boundaryLoopId", "B001"),
                                analysis(true)));
    }

    @Test
    void cannotIncludeFunctionalOpeningOrUnspecifiedBoundary() {
        for (String role : List.of("OPENING", "REPAIR")) {
            Map<String, Object> snapshot =
                    Map.of(
                            "selectionContext",
                            Map.of(
                                    "selections",
                                    List.of(
                                            Map.of("boundaryLoopId", "B001", "role", "REPAIR"),
                                            Map.of("boundaryLoopId", "B002", "role", role))),
                            "references",
                            List.of());
            if (role.equals("REPAIR"))
                assertDoesNotThrow(
                        () ->
                                VersionContextService.validateTarget(
                                        snapshot, Map.of("boundaryLoopIds", PAIR), analysis(true)));
            else
                assertThrows(
                        ResponseStatusException.class,
                        () ->
                                VersionContextService.validateTarget(
                                        snapshot, Map.of("boundaryLoopIds", PAIR), analysis(true)));
        }
        assertThrows(
                ResponseStatusException.class,
                () ->
                        VersionContextService.validateTarget(
                                Map.of(), Map.of("boundaryLoopIds", PAIR), analysis(true)));
    }
}
