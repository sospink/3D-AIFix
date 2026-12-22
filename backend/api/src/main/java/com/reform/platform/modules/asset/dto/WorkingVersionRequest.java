package com.reform.platform.modules.asset.dto;

import com.reform.platform.common.Values;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/** Explicit immutable input selection and bounded preprocessing, never arbitrary algorithm code. */
public record WorkingVersionRequest(
        String sourceVersionId,
        String expectedCurrentVersionId,
        String operation,
        String requestId,
        Preprocessing preprocessing) {
    public record Preprocessing(
            boolean keepLargestComponent,
            boolean repairWinding,
            int smoothingIterations,
            double smoothingLambda,
            Integer targetFaces,
            int denoiseIterations,
            double maxDisplacementMm,
            double featureAngleDegrees,
            List<Double> rotationDegrees) {
        public Map<String, Object> payload() {
            Map<String, Object> result = new LinkedHashMap<>();
            result.put("keepLargestComponent", keepLargestComponent);
            result.put("repairWinding", repairWinding);
            result.put("smoothingIterations", smoothingIterations);
            result.put("smoothingLambda", smoothingLambda);
            if (targetFaces != null) result.put("targetFaces", targetFaces);
            if (denoiseIterations > 0) {
                result.put("denoiseIterations", denoiseIterations);
                result.put("maxDisplacementMm", maxDisplacementMm);
                result.put("featureAngleDegrees", featureAngleDegrees);
            }
            if (rotationDegrees.stream().anyMatch(item -> item != 0))
                result.put("rotationDegrees", rotationDegrees);
            return result;
        }
    }

    public static WorkingVersionRequest parse(Map<String, Object> value) {
        Set<String> required =
                Set.of("sourceVersionId", "expectedCurrentVersionId", "operation", "requestId");
        if (!value.keySet().containsAll(required)
                || !Set.of(
                                "sourceVersionId",
                                "expectedCurrentVersionId",
                                "operation",
                                "requestId",
                                "preprocessing")
                        .containsAll(value.keySet())) throw Values.bad("工作版本字段不完整或存在未知字段");
        String source = text(value, "sourceVersionId");
        String current = text(value, "expectedCurrentVersionId");
        String operation = text(value, "operation");
        String request = text(value, "requestId");
        if (!Set.of("CONTINUE_REPAIR", "RESTORE_INPUT", "PREPROCESS").contains(operation))
            throw Values.bad("工作版本操作不支持");
        try {
            if (!UUID.fromString(request).toString().equalsIgnoreCase(request))
                throw new IllegalArgumentException();
        } catch (IllegalArgumentException error) {
            throw Values.bad("requestId必须为UUID");
        }
        Preprocessing preprocessing = null;
        if ("PREPROCESS".equals(operation)) {
            if (!(value.get("preprocessing") instanceof Map<?, ?> raw))
                throw Values.bad("预处理需要明确参数");
            var settings = Values.object(raw);
            if (!Set.of(
                            "keepLargestComponent",
                            "repairWinding",
                            "smoothingIterations",
                            "smoothingLambda",
                            "targetFaces",
                            "denoiseIterations",
                            "maxDisplacementMm",
                            "featureAngleDegrees",
                            "rotationDegrees")
                    .containsAll(settings.keySet())) throw Values.bad("预处理含未知参数");
            boolean largest = bool(settings, "keepLargestComponent"),
                    winding = bool(settings, "repairWinding");
            int iterations = integer(settings.getOrDefault("smoothingIterations", 0), 0, 5, "平滑次数");
            Object strength = settings.getOrDefault("smoothingLambda", .3);
            if (!(strength instanceof Number number)
                    || !Double.isFinite(number.doubleValue())
                    || number.doubleValue() < 0
                    || number.doubleValue() > .5) throw Values.bad("平滑强度必须在0至0.5之间");
            Integer target =
                    settings.get("targetFaces") == null
                            ? null
                            : integer(settings.get("targetFaces"), 4, 500_000, "目标面数");
            int denoise = integer(settings.getOrDefault("denoiseIterations", 0), 0, 5, "降噪次数");
            double budget =
                    number(settings.getOrDefault("maxDisplacementMm", .2), .001, 2, "降噪位移上限");
            double angle = number(settings.getOrDefault("featureAngleDegrees", 35), 10, 80, "锐边角度");
            Object rotationValue = settings.getOrDefault("rotationDegrees", List.of(0, 0, 0));
            if (!(rotationValue instanceof List<?> rawRotation) || rawRotation.size() != 3)
                throw Values.bad("轴向调整需要X/Y/Z三个角度");
            List<Double> rotation =
                    ((List<?>) rotationValue)
                            .stream().map(item -> number(item, -180, 180, "旋转角度")).toList();
            if (!largest
                    && !winding
                    && iterations == 0
                    && target == null
                    && denoise == 0
                    && rotation.stream().allMatch(item -> item == 0))
                throw Values.bad("请至少选择一项预处理操作");
            preprocessing =
                    new Preprocessing(
                            largest,
                            winding,
                            iterations,
                            number.doubleValue(),
                            target,
                            denoise,
                            budget,
                            angle,
                            rotation);
        } else if (value.containsKey("preprocessing")) {
            throw Values.bad("仅PREPROCESS操作接受预处理参数");
        }
        return new WorkingVersionRequest(
                source, current, operation, request.toLowerCase(), preprocessing);
    }

    private static String text(Map<String, Object> value, String field) {
        if (!(value.get(field) instanceof String text) || text.isBlank() || text.length() > 100)
            throw Values.bad(field + "不能为空或长度超限");
        return text;
    }

    private static boolean bool(Map<String, Object> value, String key) {
        Object item = value.getOrDefault(key, false);
        if (!(item instanceof Boolean flag)) throw Values.bad(key + "必须为布尔值");
        return flag;
    }

    private static int integer(Object value, int minimum, int maximum, String field) {
        if (!(value instanceof Byte
                || value instanceof Short
                || value instanceof Integer
                || value instanceof Long)) throw Values.bad(field + "必须为整数");
        long number = ((Number) value).longValue();
        if (number < minimum || number > maximum) throw Values.bad(field + "超出允许范围");
        return (int) number;
    }

    private static double number(Object value, double minimum, double maximum, String field) {
        if (!(value instanceof Number item)
                || !Double.isFinite(item.doubleValue())
                || item.doubleValue() < minimum
                || item.doubleValue() > maximum) throw Values.bad(field + "超出允许范围或不是有限数值");
        return ((Number) value).doubleValue();
    }
}
