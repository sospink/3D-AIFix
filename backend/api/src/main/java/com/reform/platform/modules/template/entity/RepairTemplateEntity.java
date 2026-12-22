package com.reform.platform.modules.template.entity;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import java.sql.Timestamp;

/** Current mutable recipe; revision snapshots remain separate immutable rows. */
@TableName("repair_templates")
public class RepairTemplateEntity {
    @TableId public String id;
    public String projectId;
    public String name;
    public String nameKey;
    public String description;
    public String goal;
    public String constraintsText;
    public Boolean enabled;
    public Integer revision;
    public Boolean deleted;
    public String createdBy;
    public String updatedBy;
    public Timestamp createdAt;
    public Timestamp updatedAt;
}
