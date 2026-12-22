package com.reform.platform.modules.exhibit.vo;

import com.reform.platform.modules.exhibit.domain.ExhibitScene;
import java.time.Instant;

public record ExhibitVersionView(
        String id,
        String archiveId,
        String projectId,
        String sourceVersionId,
        String createdBy,
        String title,
        String status,
        int revision,
        String motion,
        ExhibitScene scene,
        String modelUrl,
        String coverUrl,
        String referenceUrl,
        Instant createdAt,
        boolean animated) {}
