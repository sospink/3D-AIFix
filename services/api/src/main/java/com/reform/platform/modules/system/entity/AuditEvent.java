package com.reform.platform.modules.system.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import java.math.BigDecimal;
import java.sql.Timestamp;

@TableName("audit_events")
public class AuditEvent {
    @TableId(type = IdType.AUTO)
    private Long id;

    private String actor;
    private String actionName;
    private String resourceId;
    private Timestamp createdAt;

    @TableField(exist = false)
    private BigDecimal createdAtEpoch;

    public Long getId() {
        return id;
    }

    public void setId(Long value) {
        id = value;
    }

    public String getActor() {
        return actor;
    }

    public void setActor(String value) {
        actor = value;
    }

    public String getActionName() {
        return actionName;
    }

    public void setActionName(String value) {
        actionName = value;
    }

    public String getResourceId() {
        return resourceId;
    }

    public void setResourceId(String value) {
        resourceId = value;
    }

    public Timestamp getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(Timestamp value) {
        createdAt = value;
    }

    public BigDecimal getCreatedAtEpoch() {
        return createdAtEpoch;
    }

    public void setCreatedAtEpoch(BigDecimal value) {
        createdAtEpoch = value;
    }
}
