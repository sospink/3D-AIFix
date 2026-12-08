package com.reform.platform.modules.repair.entity;

import java.sql.Timestamp;

/** Composite-key immutable feedback lineage, persisted through named mapper operations. */
public class RepairFeedbackAction {
    public String assetId;
    public String requestId;
    public String actor;
    public String requestJson;
    public String parentTaskId;
    public String rootTaskId;
    public int roundNumber;
    public String planId;
    public String taskId;
    public String evidenceJson;
    public Timestamp createdAt;
}
