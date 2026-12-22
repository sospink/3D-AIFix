package com.reform.platform.modules.repair.entity;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import java.sql.Timestamp;

@TableName("repair_suggestions")
public class RepairSuggestion {
    @TableId public String id;
    public String assetId;
    public String versionId;
    public int contextRevision;
    public String suggestionJson;
    public String createdBy;
    public Timestamp createdAt;
    public String requestJson;
    public Integer appliedRevision;
    public String planId;
    public String taskId;
}
