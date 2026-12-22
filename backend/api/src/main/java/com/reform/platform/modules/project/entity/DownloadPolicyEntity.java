package com.reform.platform.modules.project.entity;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import java.sql.Timestamp;

@TableName("project_download_policies")
public class DownloadPolicyEntity {
    @TableId public String projectId;
    public Integer revision;
    public String rulesJson;
    public String updatedBy;
    public Timestamp updatedAt;
}
