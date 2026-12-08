package com.reform.platform.modules.repair.dto;

import com.reform.platform.common.Values;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

public record RepairFeedbackRequest(String requestId, String parentTaskId, String goal) {
    public static RepairFeedbackRequest parse(Map<String, Object> value) {
        if (!value.keySet().equals(Set.of("requestId", "parentTaskId", "goal")))
            throw Values.bad("反馈需要requestId、parentTaskId、goal");
        if (!(value.get("requestId") instanceof String request)
                || !(value.get("parentTaskId") instanceof String parent)
                || !(value.get("goal") instanceof String goal)
                || goal.isBlank()
                || goal.length() > 2000) throw Values.bad("反馈字段无效，目标最多2000字");
        try {
            if (!UUID.fromString(request).toString().equalsIgnoreCase(request)
                    || !UUID.fromString(parent).toString().equalsIgnoreCase(parent))
                throw new IllegalArgumentException();
        } catch (IllegalArgumentException error) {
            throw Values.bad("反馈请求和前次任务必须是UUID");
        }
        return new RepairFeedbackRequest(request.toLowerCase(), parent.toLowerCase(), goal);
    }
}
