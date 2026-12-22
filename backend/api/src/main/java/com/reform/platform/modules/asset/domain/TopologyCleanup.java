package com.reform.platform.modules.asset.domain;

import com.reform.platform.common.Values;
import java.util.List;
import java.util.Map;

/** Admission and release checks for deleting only verified zero-area faces. */
public final class TopologyCleanup {
    public static final String STRATEGY = "topology_cleanup_v1";
    public static final Map<String, Object> PARAMETERS = Map.of("removeDegenerateFaces", true);

    private TopologyCleanup() {}

    public static void requireEligible(Map<String, Object> analysis) {
        if (!(analysis.get("supportedStrategies") instanceof List<?> strategies)
                || !strategies.contains(STRATEGY)
                || !Boolean.TRUE.equals(
                        Values.object(analysis.get("topologyCleanup")).get("eligible"))) {
            throw Values.conflict("当前分析没有可验证的退化面清理方案");
        }
    }

    public static void requireQuality(Map<String, Object> q) {
        var cleanup = Values.object(q.get("topologyCleanup"));
        var before = Values.object(q.get("before"));
        var after = Values.object(q.get("after"));
        var roundtrip = Values.object(q.get("exportRoundtrip"));
        if (!Boolean.TRUE.equals(q.get("checksPassed"))
                || !Boolean.TRUE.equals(q.get("requiresHumanReview"))
                || !Boolean.FALSE.equals(q.get("hasGroundTruth"))
                || !Boolean.FALSE.equals(q.get("observedFacesPreserved"))
                || !(q.get("observedVerticesMaxDeltaMm") instanceof Number delta)
                || delta.doubleValue() != 0
                || !Integer.valueOf(0).equals(q.get("patchFaceCount"))
                || !Boolean.TRUE.equals(cleanup.get("checksPassed"))
                || !Boolean.TRUE.equals(cleanup.get("retainedFacesPreserved"))
                || !Boolean.TRUE.equals(cleanup.get("allVerticesPreserved"))
                || !(cleanup.get("removedFaceCount") instanceof Integer removed)
                || removed < 1
                || !(before.get("faceCount") instanceof Integer input)
                || !(after.get("faceCount") instanceof Integer output)
                || output < 1
                || input - output != removed
                || !Boolean.TRUE.equals(roundtrip.get("checksPassed"))) {
            throw Values.conflict("退化面清理未通过保留顶点、保留面、移除数量或导出复查");
        }
    }
}
