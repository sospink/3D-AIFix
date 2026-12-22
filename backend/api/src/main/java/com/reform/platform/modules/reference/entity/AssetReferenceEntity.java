package com.reform.platform.modules.reference.entity;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import java.sql.Timestamp;

@TableName("asset_references")
public class AssetReferenceEntity {
    @TableId public String id;
    public String assetId;
    public String assetVersionId;
    public String referenceKind;
    public String title;
    public String description;
    public String dimensionsJson;
    public String objectKey;
    public String originalName;
    public String formatName;
    public String mimeType;
    public Long byteSize;
    public String sha256;
    public Integer pixelWidth;
    public Integer pixelHeight;
    public Boolean deleted;
    public String createdBy;
    public String updatedBy;
    public Timestamp createdAt;
    public Timestamp updatedAt;
}
