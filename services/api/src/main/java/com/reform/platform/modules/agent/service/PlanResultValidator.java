package com.reform.platform.modules.agent.service;

import com.reform.platform.common.Values;
import com.reform.platform.modules.asset.domain.MultiBoundaryPatch;
import com.reform.platform.modules.asset.domain.TopologyCleanup;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** Validate untrusted model output again at the business persistence entry. */
public final class PlanResultValidator {
    private PlanResultValidator() {}

    private static final Set<String> METHODS =
            Set.of(
                    "planar_patch_v1",
                    "cylindrical_patch_v1",
                    "mirror_patch_v1",
                    "radial_shell_patch_v1",
                    "freeform_patch_v1",
                    "local_symmetry_patch_v1",
                    TopologyCleanup.STRATEGY,
                    MultiBoundaryPatch.STRATEGY,
                    "manual_review");

    public static void validate(Map<String, Object> result, String assetVersionId) {
        validate(result, assetVersionId, "USER_PROVIDED_SUMMARY");
    }

    public static void validate(
            Map<String, Object> result, String assetVersionId, String evidenceSource) {
        if (!result.keySet()
                        .equals(
                                Set.of(
                                        "kind",
                                        "status",
                                        "draft",
                                        "evidenceSource",
                                        "model",
                                        "harnessVersion",
                                        "observedToolNames"))
                || !"AGENT_PLAN".equals(result.get("kind"))
                || !"DRAFT_REQUIRES_REVIEW".equals(result.get("status"))
                || !evidenceSource.equals(result.get("evidenceSource"))
                || !"0.2.3a3".equals(result.get("harnessVersion"))
                || !text(result.get("model"), 100)) reject();
        if (!(result.get("draft") instanceof Map<?, ?>)) reject();
        Map<?, ?> draft = (Map<?, ?>) result.get("draft");
        var required =
                Set.of(
                        "assetVersionId",
                        "strategy",
                        "assumptions",
                        "requiresHumanConfirmation",
                        "usesGPU",
                        "candidateCount",
                        "rationale");
        if (!draft.keySet().containsAll(required)
                || draft.keySet().stream()
                        .anyMatch(key -> !required.contains(key) && !key.equals("parameters"))
                || !assetVersionId.equals(draft.get("assetVersionId"))
                || !(draft.get("strategy") instanceof String strategy)
                || !METHODS.contains(strategy)
                || !Boolean.TRUE.equals(draft.get("requiresHumanConfirmation"))
                || !Boolean.FALSE.equals(draft.get("usesGPU"))
                || !(draft.get("candidateCount") instanceof Integer count)
                || count < 1
                || count > 3
                || !text(draft.get("rationale"), 1500)) reject();
        if (!(draft.get("assumptions") instanceof List<?> assumptions)
                || assumptions.isEmpty()
                || assumptions.size() > 10
                || assumptions.stream().anyMatch(item -> !text(item, 500))) reject();
        if (!(result.get("observedToolNames") instanceof List<?> names)
                || names.size() > 2
                || names.stream()
                        .anyMatch(
                                name ->
                                        !(name instanceof String)
                                                || !Set.of(
                                                                "get_asset_analysis",
                                                                "get_repair_methods")
                                                        .contains(name))) reject();
        if (MultiBoundaryPatch.STRATEGY.equals(draft.get("strategy"))) {
            if (!"MESH_ANALYSIS".equals(evidenceSource)) reject();
            MultiBoundaryPatch.parameterIds(Values.object(draft.get("parameters")));
        }
        if (TopologyCleanup.STRATEGY.equals(draft.get("strategy"))
                && (!"MESH_ANALYSIS".equals(evidenceSource)
                        || !TopologyCleanup.PARAMETERS.equals(draft.get("parameters")))) reject();
        if (draft.containsKey("parameters") && !(draft.get("parameters") instanceof Map<?, ?>))
            reject();
    }

    private static boolean text(Object value, int limit) {
        return value instanceof String s && !s.isBlank() && s.length() <= limit;
    }

    private static void reject() {
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "规划结果不符合输入版本或草案约束");
    }
}
