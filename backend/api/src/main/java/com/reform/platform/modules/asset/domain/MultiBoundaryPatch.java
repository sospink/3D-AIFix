package com.reform.platform.modules.asset.domain;

import com.reform.platform.common.Values;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Repair all explicitly measured and confirmed holes of this version in one candidate. */
public final class MultiBoundaryPatch {
    public static final String STRATEGY = "multi_boundary_patch_v1";

    private MultiBoundaryPatch() {}

    private static Set<String> ids(Object value) {
        if (!(value instanceof List<?> rows) || rows.isEmpty() || rows.size() > 8)
            throw Values.bad("一次修复须指定1至8个实测缺口");
        Set<String> result = new HashSet<>();
        for (Object row : rows)
            if (!(row instanceof String id) || !id.matches("B[0-9]{3,6}") || !result.add(id))
                throw Values.bad("缺口标识无效或重复");
        return result;
    }

    public static Set<String> parameterIds(Map<String, Object> parameters) {
        if (!parameters.keySet().equals(Set.of("boundaryLoopIds", "removeDegenerateFaces"))
                || !Boolean.TRUE.equals(parameters.get("removeDegenerateFaces")))
            throw Values.bad("多孔修复需明确边界及退化面清理");
        return ids(parameters.get("boundaryLoopIds"));
    }

    public static void requireEligible(
            Map<String, Object> analysis, Map<String, Object> parameters) {
        var target = parameterIds(parameters);
        var evidence = Values.object(analysis.get("multiBoundaryPatch"));
        if (!(analysis.get("supportedStrategies") instanceof List<?> strategies)
                || !strategies.contains(STRATEGY)
                || !Boolean.TRUE.equals(evidence.get("eligible"))
                || !ids(evidence.get("boundaryLoopIds")).containsAll(target))
            throw Values.conflict("缺口清单与当前网格实算适用范围不一致");
    }

    public static void requireBoundResult(Map<String, Object> q, Map<String, Object> parameters) {
        var checked = Values.object(q.get("multiBoundaryPatch"));
        if (!ids(checked.get("closedBoundaryLoopIds")).equals(parameterIds(parameters)))
            throw Values.bad("修复候选与已批准的缺口不一致");
        requireQuality(q);
    }

    public static void requireSelection(
            Map<String, Object> analysis,
            Map<String, Object> parameters,
            List<Map<String, Object>> selections) {
        requireEligible(analysis, parameters);
        var measured =
                ids(Values.object(analysis.get("multiBoundaryPatch")).get("boundaryLoopIds"));
        var repair = parameterIds(parameters);
        var seen = new HashSet<String>();
        for (var item : selections) {
            if (!(item.get("boundaryLoopId") instanceof String id)
                    || !seen.add(id)
                    || !(repair.contains(id) ? "REPAIR" : "OPENING").equals(item.get("role")))
                throw Values.conflict("修复范围与已保存的边界用途不一致");
        }
        if (!seen.equals(measured)) throw Values.conflict("每个实测边界都须明确标记待修复或保留开口");
    }

    public static void requireProtectedResult(Map<String, Object> q, Map<String, Object> context) {
        var expected = new HashSet<String>();
        if (context.get("selections") instanceof List<?> rows)
            for (var row : rows) {
                var item = Values.object(row);
                if ("OPENING".equals(item.get("role")))
                    expected.add(item.get("boundaryLoopId").toString());
            }
        var check = Values.object(q.get("multiBoundaryPatch"));
        if (!expected.equals(protectedIds(check))) throw Values.conflict("候选未保留已确认的开口");
    }

    private static Set<String> protectedIds(Map<String, Object> check) {
        var raw = check.getOrDefault("preservedOpeningIds", List.of());
        return raw instanceof List<?> list && list.isEmpty() ? Set.of() : ids(raw);
    }

    public static void requireQuality(Map<String, Object> q) {
        var check = Values.object(q.get("multiBoundaryPatch"));
        var repaired = ids(check.get("closedBoundaryLoopIds"));
        var preserved = protectedIds(check);
        if (!java.util.Collections.disjoint(repaired, preserved)
                || repaired.size() + preserved.size() > 8) throw Values.bad("修复和保留的边界范围不合法");
        var loops = Values.object(check.get("preservedOpeningVertexIndices"));
        if (!loops.keySet().equals(preserved)) throw Values.bad("保留开口缺少原始边界证据");
        int remainingEdges = 0;
        for (String id : preserved) {
            if (!(loops.get(id) instanceof List<?> ring)
                    || ring.size() < 3
                    || ring.size() > 512
                    || ring.stream().anyMatch(v -> !(v instanceof Integer n) || n < 0)
                    || new HashSet<>(ring).size() != ring.size()) throw Values.bad("保留开口顶点序列无效");
            remainingEdges += ring.size();
        }
        var roundtrip = Values.object(q.get("exportRoundtrip"));
        if (!Boolean.TRUE.equals(q.get("checksPassed"))
                || !Boolean.TRUE.equals(q.get("requiresHumanReview"))
                || !Boolean.FALSE.equals(q.get("hasGroundTruth"))
                || !(q.get("observedVerticesMaxDeltaMm") instanceof Number delta)
                || delta.doubleValue() != 0
                || !(q.get("patchFaceCount") instanceof Integer added)
                || added < 1
                || !Boolean.TRUE.equals(check.get("checksPassed"))
                || !Boolean.TRUE.equals(check.get("retainedFacesPreserved"))
                || !Boolean.TRUE.equals(check.get("allVerticesPreserved"))
                || !(check.get("removedDegenerateFaceCount") instanceof Integer removed)
                || removed < 0
                || !Boolean.valueOf(removed == 0).equals(q.get("observedFacesPreserved"))
                || !(Values.object(q.get("before")).get("faceCount") instanceof Integer input)
                || !(Values.object(q.get("after")).get("faceCount") instanceof Integer output)
                || (long) input - removed + added != output
                || !Boolean.TRUE.equals(roundtrip.get("checksPassed"))
                || !matchesOpenings(q.get("after"), remainingEdges)
                || !matchesOpenings(roundtrip.get("topology"), remainingEdges)
                || (remainingEdges > 0
                        && !Boolean.TRUE.equals(roundtrip.get("orientedFaceCoordinatesVerified")))
                || !intersectionsChecked(q)
                || !intersectionsChecked(roundtrip))
            throw Values.conflict("多孔修复的有效面保留、封闭拓扑、局部相交或导出复核未通过");
    }

    private static boolean matchesOpenings(Object topology, int remainingEdges) {
        var s = Values.object(topology);
        return Boolean.valueOf(remainingEdges == 0).equals(s.get("watertight"))
                && Boolean.TRUE.equals(s.get("consistentWinding"))
                && Integer.valueOf(remainingEdges).equals(s.get("boundaryEdgeCount"))
                && Integer.valueOf(0).equals(s.get("nonManifoldEdgeCount"))
                && Integer.valueOf(0).equals(s.get("degenerateFaceCount"));
    }

    private static boolean intersectionsChecked(Map<String, Object> report) {
        var local =
                Values.object(
                        Values.object(report.get("localPatchQuality")).get("localIntersection"));
        return "PASS".equals(local.get("status"))
                && Boolean.TRUE.equals(local.get("allEligiblePairsChecked"))
                && Integer.valueOf(0).equals(local.get("intersectionCount"));
    }
}
