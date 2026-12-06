package com.reform.platform.modules.upload.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import java.sql.Timestamp;

/** Composite key (sessionId, chunkIndex); written with an explicit mapper statement. */
@TableName("upload_session_chunks")
public class UploadChunkEntity {
    public String sessionId;
    public Integer chunkIndex;
    public Long sizeBytes;
    public String sha256;
    public String objectKey;
    public Timestamp createdAt;
}
