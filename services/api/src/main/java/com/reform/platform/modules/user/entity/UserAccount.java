package com.reform.platform.modules.user.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import java.math.BigDecimal;
import java.sql.Timestamp;

@TableName("app_users")
public class UserAccount {
    @TableId(type = IdType.INPUT)
    private String username;

    private String displayName;
    private String passwordHash;
    private String roleName;
    private Boolean enabled;
    private Boolean deleted;
    private Timestamp createdAt;

    @TableField(exist = false)
    private BigDecimal createdAtEpoch;

    public String getUsername() {
        return username;
    }

    public void setUsername(String value) {
        username = value;
    }

    public String getDisplayName() {
        return displayName;
    }

    public void setDisplayName(String value) {
        displayName = value;
    }

    public String getPasswordHash() {
        return passwordHash;
    }

    public void setPasswordHash(String value) {
        passwordHash = value;
    }

    public String getRoleName() {
        return roleName;
    }

    public void setRoleName(String value) {
        roleName = value;
    }

    public Boolean getEnabled() {
        return enabled;
    }

    public void setEnabled(Boolean value) {
        enabled = value;
    }

    public Boolean getDeleted() {
        return deleted;
    }

    public void setDeleted(Boolean value) {
        deleted = value;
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
