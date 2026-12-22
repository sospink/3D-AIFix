package com.reform.platform.modules.repair.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import java.sql.Timestamp;

/** Database record for repair_plans; no global soft-delete or optimistic-lock side effects. */
@TableName("repair_plans")
public class RepairPlanEntity {
    @TableId(type = IdType.INPUT)
    private String id;

    private String assetId;
    private String inputVersionId;
    private String taskId;
    private String goal;
    private String status;
    private String draftJson;
    private String approvedParametersJson;
    private String approvedBy;
    private Timestamp approvedAt;
    private String createdBy;
    private Timestamp createdAt;
    private Integer contextRevision;
    private String selectionContextJson;
    private String referencesSnapshotJson;
    private String templateSnapshotJson;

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

    public String getInputVersionId() {
        return inputVersionId;
    }

    public void setInputVersionId(String inputVersionId) {
        this.inputVersionId = inputVersionId;
    }

    public String getTaskId() {
        return taskId;
    }

    public void setTaskId(String taskId) {
        this.taskId = taskId;
    }

    public String getGoal() {
        return goal;
    }

    public void setGoal(String goal) {
        this.goal = goal;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }

    public String getDraftJson() {
        return draftJson;
    }

    public void setDraftJson(String draftJson) {
        this.draftJson = draftJson;
    }

    public String getApprovedParametersJson() {
        return approvedParametersJson;
    }

    public void setApprovedParametersJson(String approvedParametersJson) {
        this.approvedParametersJson = approvedParametersJson;
    }

    public String getApprovedBy() {
        return approvedBy;
    }

    public void setApprovedBy(String approvedBy) {
        this.approvedBy = approvedBy;
    }

    public Timestamp getApprovedAt() {
        return approvedAt;
    }

    public void setApprovedAt(Timestamp approvedAt) {
        this.approvedAt = approvedAt;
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

    public Integer getContextRevision() {
        return contextRevision;
    }

    public void setContextRevision(Integer contextRevision) {
        this.contextRevision = contextRevision;
    }

    public String getSelectionContextJson() {
        return selectionContextJson;
    }

    public void setSelectionContextJson(String selectionContextJson) {
        this.selectionContextJson = selectionContextJson;
    }

    public String getReferencesSnapshotJson() {
        return referencesSnapshotJson;
    }

    public void setReferencesSnapshotJson(String referencesSnapshotJson) {
        this.referencesSnapshotJson = referencesSnapshotJson;
    }

    public String getTemplateSnapshotJson() {
        return templateSnapshotJson;
    }

    public void setTemplateSnapshotJson(String templateSnapshotJson) {
        this.templateSnapshotJson = templateSnapshotJson;
    }
}
