package com.reform.platform.modules.upload.entity;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import java.sql.Timestamp;

@TableName("upload_staging_objects")
public class UploadStagingObjectEntity {
    @TableId public String objectKey;
    public String sessionId;
    public Timestamp createdAt;
}
