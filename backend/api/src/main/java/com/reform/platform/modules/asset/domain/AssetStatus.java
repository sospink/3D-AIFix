package com.reform.platform.modules.asset.domain;

/** Exact persisted asset lifecycle values. */
public enum AssetStatus {
    ANALYZING,
    READY,
    REPAIRING,
    AWAITING_REVIEW,
    ARCHIVED,
    FAILED,
    CANCELLED
}
