package com.reform.platform.modules.system.service;

import com.reform.platform.common.DatabaseTimes;
import com.reform.platform.common.Values;
import com.reform.platform.modules.auth.service.Access;
import com.reform.platform.modules.system.mapper.AuditMapper;
import com.reform.platform.modules.system.vo.AuditPage;
import com.reform.platform.modules.system.vo.AuditView;
import org.springframework.stereotype.Service;

@Service
public class AuditQueryService {
    private final AuditMapper events;
    private final Access access;
    private final DatabaseTimes times;

    public AuditQueryService(AuditMapper events, Access access, DatabaseTimes times) {
        this.events = events;
        this.access = access;
        this.times = times;
    }

    public AuditPage list(String actor, String project, String search, int page, int size) {
        Values.page(page);
        Values.size(size);
        String pattern = Values.like(search);
        if (project == null || project.isBlank()) {
            access.requireAdmin(actor);
            project = null;
        } else {
            access.view(project, actor);
        }
        long total = events.countVisible(project, pattern);
        var items =
                events
                        .searchVisible(project, pattern, size, (page - 1) * size, times.isMysql())
                        .stream()
                        .map(AuditView::from)
                        .toList();
        return new AuditPage(items, total, page, size);
    }
}
