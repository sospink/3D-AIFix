package com.reform.platform.modules.system.vo;

import com.reform.platform.common.DatabaseTimes;
import com.reform.platform.modules.system.entity.AuditEvent;
import java.time.Instant;

public record AuditView(
        Long id, String actor, String actionName, String resourceId, Instant createdAt) {
    public static AuditView from(AuditEvent event) {
        return new AuditView(
                event.getId(),
                event.getActor(),
                event.getActionName(),
                event.getResourceId(),
                event.getCreatedAtEpoch() == null
                        ? event.getCreatedAt().toInstant()
                        : DatabaseTimes.fromEpoch(event.getCreatedAtEpoch()));
    }
}
