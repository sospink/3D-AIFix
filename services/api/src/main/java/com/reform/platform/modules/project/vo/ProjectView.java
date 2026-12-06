package com.reform.platform.modules.project.vo;

import com.reform.platform.modules.project.entity.ProjectRecord;
import java.sql.Timestamp;

public record ProjectView(
        String id,
        String ownerUsername,
        String name,
        String description,
        Timestamp createdAt,
        Boolean deleted,
        String status,
        Integer revision,
        String archivedBy,
        String archivedAt,
        String archiveReason,
        String currentRole) {
    public static ProjectView from(ProjectRecord project, String role) {
        return new ProjectView(
                project.getId(),
                project.getOwnerUsername(),
                project.getName(),
                project.getDescription(),
                project.getCreatedAt(),
                project.getDeleted(),
                project.getStatus(),
                project.getRevision(),
                project.getArchivedBy(),
                project.getArchivedAt() == null
                        ? null
                        : project.getArchivedAt().toInstant().toString(),
                project.getArchiveReason(),
                role);
    }
}
