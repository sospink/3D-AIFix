package com.reform.platform.modules.asset.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.reform.platform.modules.asset.domain.AssetStatus;
import java.sql.Timestamp;

/** Persisted asset identity; versions and file bytes are stored independently. */
@TableName("assets")
public class AssetEntity {
    @TableId(type = IdType.INPUT)
    private String id;

    private String projectId;
    private String name;
    private String units;
    private String upAxis;
    private String status;
    private String sourceType;
    private String currentVersionId;
    private String adoptedVersionId;
    private String createdBy;
    private Timestamp createdAt;
    private Timestamp updatedAt;
    private Boolean deleted;

    public static AssetEntity source(
            String id,
            String projectId,
            String name,
            String units,
            String upAxis,
            String versionId,
            String actor,
            Timestamp createdAt,
            Timestamp updatedAt) {
        AssetEntity asset = new AssetEntity();
        asset.id = id;
        asset.projectId = projectId;
        asset.name = name;
        asset.units = units;
        asset.upAxis = upAxis;
        asset.status = AssetStatus.ANALYZING.name();
        asset.sourceType = "LOCAL_IMPORT";
        asset.currentVersionId = versionId;
        asset.createdBy = actor;
        asset.createdAt = createdAt;
        asset.updatedAt = updatedAt;
        return asset;
    }

    public String getId() {
        return id;
    }

    public void setId(String id) {
        this.id = id;
    }

    public String getProjectId() {
        return projectId;
    }

    public void setProjectId(String projectId) {
        this.projectId = projectId;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public String getUnits() {
        return units;
    }

    public void setUnits(String units) {
        this.units = units;
    }

    public String getUpAxis() {
        return upAxis;
    }

    public void setUpAxis(String upAxis) {
        this.upAxis = upAxis;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }

    public String getSourceType() {
        return sourceType;
    }

    public void setSourceType(String sourceType) {
        this.sourceType = sourceType;
    }

    public String getCurrentVersionId() {
        return currentVersionId;
    }

    public void setCurrentVersionId(String currentVersionId) {
        this.currentVersionId = currentVersionId;
    }

    public String getAdoptedVersionId() {
        return adoptedVersionId;
    }

    public void setAdoptedVersionId(String adoptedVersionId) {
        this.adoptedVersionId = adoptedVersionId;
    }

    public String getCreatedBy() {
        return createdBy;
    }

    public void setCreatedBy(String createdBy) {
        this.createdBy = createdBy;
    }

    public Timestamp getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(Timestamp createdAt) {
        this.createdAt = createdAt;
    }

    public Timestamp getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(Timestamp updatedAt) {
        this.updatedAt = updatedAt;
    }

    public Boolean getDeleted() {
        return deleted;
    }

    public void setDeleted(Boolean deleted) {
        this.deleted = deleted;
    }
}
