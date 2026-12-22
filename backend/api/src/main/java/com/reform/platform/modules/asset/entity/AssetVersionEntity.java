package com.reform.platform.modules.asset.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import java.sql.Timestamp;

/** Database record for asset_versions; no global soft-delete or optimistic-lock side effects. */
@TableName("asset_versions")
public class AssetVersionEntity {
    @TableId(type = IdType.INPUT)
    private String id;

    private String assetId;
    private String kind;
    private String sourceVersionId;
    private String taskId;
    private String status;
    private String sourceUnits;
    private String sourceUpAxis;
    private String analysisJson;
    private String qualityJson;
    private Timestamp createdAt;

    public String getId() {
        return id;
    }

    public void setId(String id) {
        this.id = id;
    }

    public String getAssetId() {
        return assetId;
    }

    public void setAssetId(String assetId) {
        this.assetId = assetId;
    }

    public String getKind() {
        return kind;
    }

    public void setKind(String kind) {
        this.kind = kind;
    }

    public String getSourceVersionId() {
        return sourceVersionId;
    }

    public void setSourceVersionId(String sourceVersionId) {
        this.sourceVersionId = sourceVersionId;
    }

    public String getTaskId() {
        return taskId;
    }

    public void setTaskId(String taskId) {
        this.taskId = taskId;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }

    public String getSourceUnits() {
        return sourceUnits;
    }

    public void setSourceUnits(String sourceUnits) {
        this.sourceUnits = sourceUnits;
    }

    public String getSourceUpAxis() {
        return sourceUpAxis;
    }

    public void setSourceUpAxis(String sourceUpAxis) {
        this.sourceUpAxis = sourceUpAxis;
    }

    public String getAnalysisJson() {
        return analysisJson;
    }

    public void setAnalysisJson(String analysisJson) {
        this.analysisJson = analysisJson;
    }

    public String getQualityJson() {
        return qualityJson;
    }

    public void setQualityJson(String qualityJson) {
        this.qualityJson = qualityJson;
    }

    public Timestamp getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(Timestamp createdAt) {
        this.createdAt = createdAt;
    }
}
