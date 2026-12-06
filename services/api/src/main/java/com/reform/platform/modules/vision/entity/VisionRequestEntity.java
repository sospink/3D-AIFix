package com.reform.platform.modules.vision.entity;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import java.sql.Timestamp;

@TableName("vision_requests")
public class VisionRequestEntity {
    @TableId public String id;
    public String projectId;
    public String assetId;
    public String assetVersionId;
    public String referenceId;
    public String taskId;
    public String idempotencyKey;
    public String sourceSha256;
    public Integer contextRevision;
    public String providerName;
    public String modelName;
    public String requestedBy;
    public Timestamp consentAt;
    public String status;
    public String errorCode;
    public String normalizationJson;
    public String resultJson;
    public String appliedReferenceId;
    public String appliedDescription;
    public String appliedBy;
    public Timestamp appliedAt;
    public Integer appliedContextRevision;
    public Timestamp createdAt;
    public Timestamp updatedAt;
}
