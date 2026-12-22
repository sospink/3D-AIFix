package com.reform.platform.modules.asset.domain;

import com.reform.platform.common.Values;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Shared gate before adopting a candidate or using it as a subsequent working input. */
public final class CandidateQuality {
    private CandidateQuality() {}

    public static void requireUsable(Map<String, Object> quality) {
        if (MultiBoundaryPatch.STRATEGY.equals(quality.get("strategy"))) {
            MultiBoundaryPatch.requireQuality(quality);
            return;
        }
        if (TopologyCleanup.STRATEGY.equals(quality.get("strategy"))) {
            TopologyCleanup.requireQuality(quality);
            return;
        }
        if ("local_symmetry_patch_v1".equals(quality.get("strategy"))) {
            var local = Values.object(quality.get("localPatchQuality"));
            var exported = Values.object(quality.get("exportRoundtrip"));
            var exportedLocal = Values.object(exported.get("localPatchQuality"));
            if (!"RESEARCH_HYPOTHESIS".equals(quality.get("reconstructionMode"))
                    || !"RESEARCH_HYPOTHESIS"
                            .equals(Values.object(quality.get("fit")).get("reconstructionMode"))
                    || !"NOT_EVALUATED".equals(quality.get("shapeAccuracy"))
                    || !Boolean.TRUE.equals(exported.get("checksPassed"))
                    || !"PASS".equals(Values.object(local.get("localIntersection")).get("status"))
                    || !"PASS"
                            .equals(
                                    Values.object(exportedLocal.get("localIntersection"))
                                            .get("status")))
                throw Values.conflict("局部对应部件候选必须明确研究用途并通过局部与导出检查");
        }
        if (!Boolean.TRUE.equals(quality.get("requiresHumanReview"))
                || !Boolean.FALSE.equals(quality.get("hasGroundTruth"))
                || !Boolean.TRUE.equals(quality.get("checksPassed"))
                || !Boolean.TRUE.equals(quality.get("observedFacesPreserved"))
                || !(quality.get("observedVerticesMaxDeltaMm") instanceof Number delta)
                || delta.doubleValue() != 0
                || !(quality.get("patchFaceCount") instanceof Number faces)
                || faces.intValue() < 1) {
            throw Values.conflict("候选未通过保留区域和补片基本检查");
        }
        if (!(quality.get("checks") instanceof List<?> checks)) {
            throw Values.conflict("候选关键质量检查未通过");
        }
        for (String required :
                Set.of(
                        "observed_geometry_preserved",
                        "boundary_reduced",
                        "nonmanifold_and_winding")) {
            if (checks.stream()
                    .noneMatch(
                            item ->
                                    item instanceof Map<?, ?> entry
                                            && required.equals(entry.get("id"))
                                            && "PASS".equals(entry.get("status"))))
                throw Values.conflict("候选关键质量检查未通过");
        }
    }
}
