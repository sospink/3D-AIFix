package com.reform.platform.modules.asset.entity;

import java.sql.Timestamp;

/** Explicit composite-key action record; persisted only through named mapper statements. */
public class WorkingVersionAction {
    public String assetId;
    public String requestId;
    public String actor;
    public String requestJson;
    public String operation;
    public String sourceVersionId;
    public String versionId;
    public String taskId;
    public Timestamp createdAt;
}
