package com.reform.platform.modules.repair.domain;

import com.reform.platform.modules.asset.domain.MultiBoundaryPatch;
import com.reform.platform.modules.asset.domain.ScanPreset;
import com.reform.platform.modules.asset.domain.TopologyCleanup;
import java.util.*;

/** Conservative suggestions from the measured working mesh. An open ring is not proof of damage. */
public final class RepairRecognition {
    private RepairRecognition() {}

    private record Ring(
            String id,
            Map<?, ?> loop,
            double size,
            double relative,
            double circularity,
            double planarRatio,
            double collarAngle) {
        boolean roundRim() {
            return circularity >= .90 && planarRatio <= .035;
        }

        boolean supported(String method) {
            return eligible(map(loop.get("methodEligibility")).get(method));
        }
    }

    private static Map<?, ?> map(Object value) {
        return value instanceof Map<?, ?> m ? m : Map.of();
    }

    private static List<?> list(Object value) {
        return value instanceof List<?> l ? l : List.of();
    }

    private static double number(Object value) {
        return value instanceof Number n && Double.isFinite(n.doubleValue())
                ? n.doubleValue()
                : Double.NaN;
    }

    private static boolean eligible(Object info) {
        return Boolean.TRUE.equals(map(info).get("eligible"));
    }

    private static double[] point(Object value) {
        List<?> p = list(value);
        return p.size() == 3
                ? new double[] {number(p.get(0)), number(p.get(1)), number(p.get(2))}
                : new double[] {Double.NaN, Double.NaN, Double.NaN};
    }

    private static double norm(double[] p) {
        return Math.hypot(Math.hypot(p[0], p[1]), p[2]);
    }

    private static Ring ring(Map<?, ?> loop, double diagonal) {
        Map<?, ?> e = map(loop.get("recognitionEvidence"));
        double size = number(e.get("diameterMm"));
        double circle = number(e.get("projectedCircularity"));
        // Older reports persist ordered coordinates. Reuse those to detect likely openings;
        // a missing neighbourhood measurement never becomes evidence for filling a hole.
        List<?> points = list(loop.get("points"));
        if ((!Double.isFinite(size) || !Double.isFinite(circle)) && points.size() >= 3) {
            double[]
                    min =
                            {
                                Double.POSITIVE_INFINITY,
                                Double.POSITIVE_INFINITY,
                                Double.POSITIVE_INFINITY
                            },
                    max = {-min[0], -min[1], -min[2]},
                    area = new double[3];
            double[] o = point(points.get(0));
            for (int i = 0; i < points.size(); i++) {
                double[] a = point(points.get(i)), b = point(points.get((i + 1) % points.size()));
                for (int j = 0; j < 3; j++) {
                    min[j] = Math.min(min[j], a[j]);
                    max[j] = Math.max(max[j], a[j]);
                    a[j] -= o[j];
                    b[j] -= o[j];
                }
                for (int j = 0; j < 3; j++)
                    area[j] += a[(j + 1) % 3] * b[(j + 2) % 3] - a[(j + 2) % 3] * b[(j + 1) % 3];
            }
            size = Math.hypot(Math.hypot(max[0] - min[0], max[1] - min[1]), max[2] - min[2]);
            double length = number(loop.get("perimeterMm"));
            circle = 2 * Math.PI * norm(area) / (length * length);
        }
        double collarAngle = number(e.get("neighborhoodDihedralP95Deg"));
        // Some older reports already measured the worst normal in the fitted surface collar.
        var freeform = map(map(loop.get("methodEligibility")).get("freeform_patch_v1"));
        double minimumDot = number(map(freeform.get("fit")).get("minimumChartNormalDot"));
        if (!Double.isFinite(collarAngle)
                && eligible(freeform)
                && minimumDot >= 0
                && minimumDot <= 1) {
            collarAngle = Math.toDegrees(Math.acos(minimumDot));
        }
        return new Ring(
                String.valueOf(loop.get("id")),
                loop,
                size,
                size / diagonal,
                circle,
                number(loop.get("planarityResidualMm")) / size,
                collarAngle);
    }

    private record Decision(String kind, String reason) {}

    private static Decision decide(Ring r, List<Ring> rings) {
        var methods = map(r.loop.get("methodEligibility"));
        var radial = map(methods.get("radial_shell_patch_v1"));
        if (rings.size() == 2
                && eligible(radial)
                && "OBSERVED_RADIAL_SHELL_PRIOR_MATCHED".equals(radial.get("reasonCode"))
                && list(radial.get("boundaryLoopIds")).contains(r.id)
                && number(map(radial.get("fit")).get("minimumSampledWallGapMm")) > .2)
            return new Decision("REPAIR", "内外两层边界均通过环向拟合，预测壁间距为正，建议成对修复。");
        var local = map(methods.get("local_symmetry_patch_v1"));
        var prior = map(local.get("measuredPrior"));
        if (rings.size() == 1
                && !list(local.get("parameterCandidates")).isEmpty()
                && number(prior.get("matchedSampleCount")) >= 16
                && number(prior.get("pairedCrossSections")) >= 12
                && Double.isFinite(number(prior.get("observedP95Mm")))
                && Double.isFinite(number(prior.get("midplaneOffsetP95Mm"))))
            return new Decision("REPAIR", "观测面在对侧找到匹配部件，可按已测对称面形成补建候选，请核对实物用途。");
        if (r.roundRim()) return new Decision("PRESERVE", "边缘接近规则圆环，按可能的功能开口保留。");
        boolean repeated =
                rings.stream()
                        .anyMatch(
                                s ->
                                        s != r
                                                && Math.abs(s.size / r.size - 1) < .07
                                                && Math.abs(s.circularity - r.circularity) < .035);
        if (repeated) return new Decision("UNCERTAIN", "模型上还有形状和尺寸相近的开口，无法确定用途，本次保留。");
        boolean localFit =
                r.supported("planar_patch_v1")
                        || r.supported("cylindrical_patch_v1")
                        || r.supported("multi_boundary_patch_v1")
                        || r.supported("freeform_patch_v1");
        boolean continuous = r.collarAngle >= 0 && r.collarAngle <= 25;
        boolean irregular = r.circularity > 0 && r.circularity < .84;
        if (localFit
                && continuous
                && irregular
                && r.relative > 0
                && r.relative <= .20
                && r.planarRatio <= .12) return new Decision("REPAIR", "缺口较小，周边曲面能连续延伸，建议沿现有表面补齐。");
        return new Decision("UNCERTAIN", "目前的测量不足以区分缺损与原有开口，本次保留。");
    }

    public static Map<String, Object> classify(
            Map<String, Object> analysis, List<Map<String, Object>> savedSelections) {
        return classify(analysis, savedSelections, false);
    }

    public static Map<String, Object> classify(
            Map<String, Object> analysis,
            List<Map<String, Object>> savedSelections,
            boolean preset) {
        double diagonal = norm(point(map(analysis.get("bounds")).get("dimensions")));
        List<Ring> rings =
                list(analysis.get("boundaryLoops")).stream()
                        .map(RepairRecognition::map)
                        .filter(m -> m.get("id") instanceof String)
                        .map(m -> ring(m, diagonal))
                        .toList();
        Map<String, Map<String, Object>> saved = new HashMap<>();
        for (var selection : savedSelections)
            saved.put(String.valueOf(selection.get("boundaryLoopId")), selection);
        List<Map<String, Object>> items = new ArrayList<>();
        List<Ring> targets = new ArrayList<>();
        String scan = preset ? ScanPreset.role(analysis) : "";
        var labels =
                Map.of(
                        "B001", "背部微孔", "B002", "右前臂微孔", "B003", "右腋缺口", "B004", "底座后缘", "B005",
                        "腿部微孔", "B006", "底座前缘", "B007", "颈后微孔");
        boolean paired =
                "joined".equals(scan)
                        && rings.size() == labels.size()
                        && rings.stream()
                                .map(Ring::id)
                                .collect(java.util.stream.Collectors.toSet())
                                .equals(labels.keySet())
                        && number(analysis.get("boundaryEdgeCount")) == 70
                        && eligible(analysis.get("multiBoundaryPatch"))
                        && list(analysis.get("supportedStrategies"))
                                .contains(MultiBoundaryPatch.STRATEGY);
        int uncertain = 0;
        for (Ring r : rings) {
            var manual = saved.get(r.id);
            var d =
                    paired
                            ? new Decision("REPAIR", labels.get(r.id) + "：沿现有边缘补齐，保留周围扫描表面。")
                            : decide(r, rings);
            if (manual != null)
                d =
                        "REPAIR".equals(manual.get("role"))
                                ? new Decision("REPAIR", "沿用已确认的修复区域。")
                                : new Decision("PRESERVE", "沿用已确认的保留开口。");
            if (d.kind.equals("REPAIR")) targets.add(r);
            if (d.kind.equals("UNCERTAIN")) uncertain++;
            items.add(
                    Map.of(
                            "boundaryLoopId",
                            r.id,
                            "decision",
                            d.kind,
                            "role",
                            d.kind.equals("REPAIR") ? "REPAIR" : "OPENING",
                            "reason",
                            d.reason,
                            "name",
                            manual == null
                                    ? (paired ? labels.get(r.id) : "区域 " + (items.size() + 1))
                                    : Objects.toString(
                                            manual.get("name"), "区域 " + (items.size() + 1)),
                            "source",
                            manual == null ? (paired ? "PRESET" : "MEASUREMENT") : "USER"));
        }
        String strategy = "manual_review";
        Map<String, Object> params = Map.of();
        var supported = list(analysis.get("supportedStrategies"));
        if (rings.isEmpty()
                && supported.contains(TopologyCleanup.STRATEGY)
                && eligible(analysis.get("topologyCleanup"))) {
            strategy = TopologyCleanup.STRATEGY;
            params = TopologyCleanup.PARAMETERS;
        } else if (!targets.isEmpty()) {
            if (supported.contains(MultiBoundaryPatch.STRATEGY)
                    && eligible(analysis.get("multiBoundaryPatch"))) {
                strategy = MultiBoundaryPatch.STRATEGY;
                params =
                        Map.of(
                                "boundaryLoopIds",
                                targets.stream().map(Ring::id).toList(),
                                "removeDegenerateFaces",
                                true);
            } else if (targets.size() == 1) {
                var r = targets.getFirst();
                for (String method :
                        List.of("planar_patch_v1", "cylindrical_patch_v1", "freeform_patch_v1")) {
                    if (supported.contains(method) && r.supported(method)) {
                        strategy = method;
                        params = Map.of("boundaryLoopId", r.id);
                        break;
                    }
                }
            }
        }
        var options =
                MeasuredPlanOptions.collect(
                        analysis, targets.stream().map(Ring::id).toList(), strategy, params);
        if (!options.isEmpty()) {
            strategy = options.getFirst().get("strategy").toString();
            params = com.reform.platform.common.Values.object(options.getFirst().get("parameters"));
        }
        boolean clean =
                rings.isEmpty()
                        && Boolean.TRUE.equals(analysis.get("watertight"))
                        && number(analysis.get("degenerateFaceCount")) == 0
                        && number(analysis.get("nonManifoldEdgeCount")) == 0
                        && Boolean.TRUE.equals(analysis.get("consistentWinding"))
                        && number(map(analysis.get("inputQuality")).get("duplicateFaceCount")) == 0;
        String summary =
                rings.isEmpty()
                        ? (strategy.equals(TopologyCleanup.STRATEGY)
                                ? "可以清理已测出的退化面，并保留原有表面。"
                                : clean ? "模型已闭合，本次检查未发现需要修补的问题。" : "目前没有可自动处理的区域，建议查看模型检查结果。")
                        : "发现 "
                                + rings.size()
                                + " 处开口，建议修补 "
                                + targets.size()
                                + " 处，保留 "
                                + (rings.size() - targets.size())
                                + " 处。"
                                + (uncertain > 0 ? "其中 " + uncertain + " 处用途不确定。" : "");
        if (!targets.isEmpty() && strategy.equals("manual_review"))
            summary += "当前模型没有能安全执行这组标记的方法，请调整范围或查看高级选项。";
        String protection = "保留已扫描到的有效表面和指定开口，完成后检查新增补片。";
        if (preset) {
            if (paired) {
                summary = "画面左侧的陶俑右前臂已按内置扫描参考试拼。" + summary;
                protection = "按参考保留袖口、衣褶和手指间的握持通道，修补标记的小孔，完成后复核接缝。";
            } else if ("torso".equals(scan)) {
                summary = "画面左侧缺少陶俑的右前臂，已匹配内置前臂参考。";
                protection = "先按参考试拼右前臂，再检查扫描缺口，保留袖口轮廓。";
            } else if ("arm".equals(scan)) {
                summary = "这是陶俑的右前臂参考件，位于正面画面的左侧。";
                protection = "从缺臂主体开始修复，系统将按内置参考试拼并保留握持通道。";
            }
            summary = "预置演示 · " + summary;
        }
        return Map.of(
                "options",
                options,
                "items",
                items,
                "strategy",
                strategy,
                "parameters",
                params,
                "summary",
                summary,
                "protectionNote",
                protection,
                "goal",
                summary + protection);
    }
}
