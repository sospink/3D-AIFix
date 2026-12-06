package com.reform.platform.modules.system.service;

import com.reform.platform.modules.system.entity.AuditEvent;
import com.reform.platform.modules.system.mapper.AuditMapper;
import org.springframework.stereotype.Service;

/** Joins the caller's transaction so successful writes and their audit event commit together. */
@Service
public class AuditWriter {
    private final AuditMapper events;

    public AuditWriter(AuditMapper events) {
        this.events = events;
    }

    public void record(String actor, String action, String resource) {
        var event = new AuditEvent();
        event.setActor(actor);
        event.setActionName(action);
        event.setResourceId(resource);
        events.insert(event);
    }
}
