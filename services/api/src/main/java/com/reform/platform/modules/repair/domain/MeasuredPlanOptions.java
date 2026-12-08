package com.reform.platform.modules.repair.domain;

import com.reform.platform.common.Values;
import java.util.*;

/** Frozen geometry candidates. Only explicitly bounded numeric leaves can change. */
public final class MeasuredPlanOptions {
    private MeasuredPlanOptions() {}

    private static final Set<String> TUNABLE =
            Set.of(
                    "freeform.smoothing",
                    "freeform.maxDeviationMm",
                    "freeform.targetEdgeMm",
                    "localSymmetry.seamGapMm",
                    "localSymmetry.transitionMm",
                    "localSymmetry.collarTension");
    private static final List<String> METHODS =
            List.of(
                    "planar_patch_v1",
                    "cylindrical_patch_v1",
                    "freeform_patch_v1",
                    "mirror_patch_v1",
                    "local_symmetry_patch_v1",
                    "radial_shell_patch_v1");

    static List<Map<String, Object>> collect(
            Map<String, Object> analysis,
            List<String> targets,
            String fallback,
            Map<String, Object> parameters) {
        var options = new ArrayList<Map<String, Object>>();
        var supported = new HashSet<Object>();
        for (String field : List.of("supportedStrategies", "conditionalStrategies"))
            if (analysis.get(field) instanceof List<?> list) supported.addAll(list);
        if (analysis.get("boundaryLoops") instanceof List<?> loops)
            for (Object raw : loops) {
                var loop = Values.object(raw);
                if (!targets.contains(loop.get("id"))) continue;
                var eligibility = Values.object(loop.get("methodEligibility"));
                for (String method : METHODS) {
                    if (!supported.contains(method)) continue;
                    var fit = Values.object(eligibility.get(method));
                    boolean conditional =
                            Set.of("local_symmetry_patch_v1", "mirror_patch_v1").contains(method)
                                    && analysis.get("conditionalStrategies")
                                            instanceof List<?> conditionalMethods
                                    && conditionalMethods.contains(method);
                    if ((!conditional && !Boolean.TRUE.equals(fit.get("eligible")))
                            || !(fit.get("parameterCandidates") instanceof List<?> candidates))
                        continue;
                    for (Object row : candidates) {
                        var data = Values.object(row);
                        var params = Values.object(data.get("parameters"));
                        boolean bound =
                                targets.size() == 1
                                        && targets.getFirst().equals(params.get("boundaryLoopId"));
                        if (params.get("boundaryLoopIds") instanceof List<?> pair)
                            bound =
                                    pair.size() == targets.size()
                                            && new HashSet<>(pair).equals(new HashSet<>(targets));
                        if (!bound) continue;
                        var option =
                                Map.<String, Object>of(
                                        "strategy",
                                        method,
                                        "parameters",
                                        params,
                                        "parameterBounds",
                                        Values.object(data.get("parameterBounds")),
                                        "reason",
                                        Objects.toString(data.get("reason"), "当前边界通过几何预检"));
                        if (options.size() < 24 && !options.contains(option)) options.add(option);
                    }
                }
            }
        if (!"manual_review".equals(fallback)
                && options.stream().noneMatch(o -> fallback.equals(o.get("strategy")))) {
            var legacy = parameters;
            if ("freeform_patch_v1".equals(fallback))
                legacy =
                        Map.of(
                                "boundaryLoopId",
                                targets.getFirst(),
                                "freeform",
                                Map.of(
                                        "smoothing",
                                        0.001,
                                        "maxDeviationMm",
                                        0.2,
                                        "targetEdgeMm",
                                        2.0));
            options.addFirst(
                    Map.of(
                            "strategy",
                            fallback,
                            "parameters",
                            legacy,
                            "parameterBounds",
                            Map.of(),
                            "reason",
                            "当前分析已通过该方法的预检"));
        }
        options.sort(
                java.util.Comparator.comparingInt(
                        option ->
                                switch (option.get("strategy").toString()) {
                                    case "local_symmetry_patch_v1", "radial_shell_patch_v1" -> 0;
                                    case "mirror_patch_v1" -> 1;
                                    default -> 2;
                                }));
        return List.copyOf(options);
    }

    public static boolean allows(
            Map<String, Object> contract, Object strategy, Map<String, Object> parameters) {
        if (!(contract.get("options") instanceof List<?> options))
            return Objects.equals(strategy, contract.get("strategy"))
                    && matches(contract.get("parameters"), parameters, Map.of(), "");
        return options.stream()
                .map(Values::object)
                .anyMatch(
                        o ->
                                Objects.equals(strategy, o.get("strategy"))
                                        && matches(
                                                o.get("parameters"),
                                                parameters,
                                                Values.object(o.get("parameterBounds")),
                                                ""));
    }

    private static boolean matches(
            Object expected, Object actual, Map<String, Object> ranges, String path) {
        if (expected instanceof Map<?, ?> fields) {
            if (!(actual instanceof Map<?, ?> supplied)
                    || !fields.keySet().equals(supplied.keySet())) return false;
            for (var entry : fields.entrySet())
                if (!matches(
                        entry.getValue(),
                        supplied.get(entry.getKey()),
                        ranges,
                        path.isEmpty() ? entry.getKey().toString() : path + "." + entry.getKey()))
                    return false;
            return true;
        }
        if (expected instanceof List<?> list) {
            if (!(actual instanceof List<?> found) || list.size() != found.size()) return false;
            for (int i = 0; i < list.size(); i++)
                if (!matches(list.get(i), found.get(i), Map.of(), "")) return false;
            return true;
        }
        if (expected instanceof Number n && actual instanceof Number a) {
            double value = a.doubleValue();
            if (!Double.isFinite(value)) return false;
            if (TUNABLE.contains(path)
                    && ranges.get(path) instanceof Map<?, ?> b
                    && b.get("min") instanceof Number min
                    && b.get("max") instanceof Number max)
                return value >= min.doubleValue() && value <= max.doubleValue();
            return Double.compare(value, n.doubleValue()) == 0;
        }
        return Objects.equals(expected, actual);
    }
}
