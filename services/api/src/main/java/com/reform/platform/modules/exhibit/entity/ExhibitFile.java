package com.reform.platform.modules.exhibit.entity;

import com.baomidou.mybatisplus.annotation.*;
import java.sql.Timestamp;

@TableName("exhibit_files")
public class ExhibitFile {
    @TableId(type = IdType.INPUT)
    public String id;

    public String archiveId, originalExhibitId, kind, contentType, sha256, objectKey;
    public long byteSize;
    public boolean animated;
    public Timestamp createdAt;
}
