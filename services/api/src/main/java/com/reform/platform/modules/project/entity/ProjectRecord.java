package com.reform.platform.modules.project.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import java.sql.Timestamp;

@TableName("projects")
public class ProjectRecord {
    @TableId(type = IdType.INPUT)
    private String id;

    private String ownerUsername;
    private String name;
    private String description;
    private Timestamp createdAt;
    private Boolean deleted;
    private String status;
    private Integer revision;
    private String archivedBy;
    private Timestamp archivedAt;
    private String archiveReason;

    public String getId() {
        return id;
    }

    public void setId(String value) {
        id = value;
    }

    public String getOwnerUsername() {
        return ownerUsername;
    }

    public void setOwnerUsername(String value) {
        ownerUsername = value;
    }

    public String getName() {
        return name;
    }

    public void setName(String value) {
        name = value;
    }

    public String getDescription() {
        return description;
    }

    public void setDescription(String value) {
        description = value;
    }

    public Timestamp getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(Timestamp value) {
        createdAt = value;
    }

    public Boolean getDeleted() {
        return deleted;
    }

    public void setDeleted(Boolean value) {
        deleted = value;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String value) {
        status = value;
    }

    public Integer getRevision() {
        return revision;
    }

    public void setRevision(Integer value) {
        revision = value;
    }

    public String getArchivedBy() {
        return archivedBy;
    }

    public void setArchivedBy(String value) {
        archivedBy = value;
    }

    public Timestamp getArchivedAt() {
        return archivedAt;
    }

    public void setArchivedAt(Timestamp value) {
        archivedAt = value;
    }

    public String getArchiveReason() {
        return archiveReason;
    }

    public void setArchiveReason(String value) {
        archiveReason = value;
    }
}
