package com.reform.platform.modules.exhibit.entity;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import java.time.Instant;

@TableName("exhibit_generation_stages")
public class ExhibitStage {
    @TableId public String id;
    public String versionId, projectId, actor, requestKey, kind, prompt, status;
    public String providerId, receipt, sceneJson, resultFileId, leaseToken, errorCode;
    public String sourceSha256, referenceSha256, motionObjectKey, motionSha256;
    public Long motionByteSize;
    public int revision, attempts;
    public boolean quotaReleased, preset;
    public Instant dueAt, createdAt, updatedAt;
}
