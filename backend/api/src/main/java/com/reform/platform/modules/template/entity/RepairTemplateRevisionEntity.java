package com.reform.platform.modules.template.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import java.sql.Timestamp;

/** Composite key (templateId, revision), never updated in place. */
@TableName("repair_template_revisions")
public class RepairTemplateRevisionEntity {
    public String templateId;
    public String projectId;
    public Integer revision;
    public String snapshotJson;
    public Timestamp recordedAt;
}
