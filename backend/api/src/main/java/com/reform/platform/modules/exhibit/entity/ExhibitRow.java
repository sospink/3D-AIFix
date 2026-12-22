package com.reform.platform.modules.exhibit.entity;

import com.baomidou.mybatisplus.annotation.*;
import java.sql.Timestamp;

@TableName("exhibit_versions")
public class ExhibitRow {
    @TableId(type = IdType.INPUT)
    public String id;

    public String archiveId,
            projectId,
            sourceVersionId,
            createdBy,
            draftOwner,
            title,
            status,
            motion,
            sceneJson,
            modelFileId,
            coverFileId,
            referenceFileId;
    public int revision;
    public Timestamp createdAt;
}
