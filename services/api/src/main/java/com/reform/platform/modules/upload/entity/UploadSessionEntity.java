package com.reform.platform.modules.upload.entity;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import java.sql.Timestamp;

@TableName("upload_sessions")
public class UploadSessionEntity {
    @TableId public String id;
    public String projectId;
    public String createdBy;
    public String idempotencyKey;
    public String metadataSha256;
    public String assetName;
    public String filename;
    public String formatName;
    public Long sizeBytes;
    public String sha256;
    public String units;
    public String upAxis;
    public String sourceType;
    public Integer chunkSizeBytes;
    public Integer chunkCount;
    public String status;
    public String assetId;
    public String taskId;
    public Boolean cleanupPending;
    public Timestamp createdAt;
    public Timestamp updatedAt;
    public Timestamp expiresAt;
}
