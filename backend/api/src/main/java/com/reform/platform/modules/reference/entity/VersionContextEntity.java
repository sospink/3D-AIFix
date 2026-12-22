package com.reform.platform.modules.reference.entity;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import java.sql.Timestamp;

@TableName("asset_version_contexts")
public class VersionContextEntity {
    @TableId public String assetVersionId;
    public String assetId;
    public Integer revision;
    public String selectionJson;
    public String updatedBy;
    public Timestamp updatedAt;
}
