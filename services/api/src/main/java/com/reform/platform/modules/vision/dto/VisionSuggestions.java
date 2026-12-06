package com.reform.platform.modules.vision.dto;

import com.reform.platform.common.Values;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Bounded human-review text, never executable parameters or geometry constraints. */
public record VisionSuggestions(
        List<String> observations, List<String> uncertainties, List<String> limitations) {
    public static VisionSuggestions parse(Object value) {
        if (!(value instanceof Map<?, ?> raw)
                || !raw.keySet().equals(Set.of("observations", "uncertainties", "limitations")))
            throw Values.bad("视觉结果仅允许观察、不确定项及限制三组文字");
        return new VisionSuggestions(
                texts(raw.get("observations"), 1, "观察"),
                texts(raw.get("uncertainties"), 0, "不确定项"),
                texts(raw.get("limitations"), 1, "限制"));
    }

    public Map<String, Object> asMap() {
        var result = new LinkedHashMap<String, Object>();
        result.put("observations", observations);
        result.put("uncertainties", uncertainties);
        result.put("limitations", limitations);
        return result;
    }

    private static List<String> texts(Object value, int minimum, String label) {
        if (!(value instanceof List<?> list) || list.size() < minimum || list.size() > 6)
            throw Values.bad(label + "需为有界文字数组");
        return list.stream().map(item -> VisionRequests.text(item, 500, label)).toList();
    }
}
