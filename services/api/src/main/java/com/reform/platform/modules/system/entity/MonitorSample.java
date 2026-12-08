package com.reform.platform.modules.system.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

/** Append-only host observations. Missing/unsupported measurements remain NULL. */
@TableName("platform_monitor_samples")
public class MonitorSample {
    @TableId(type = IdType.INPUT)
    private final Long sampledAtMs;

    private final Double cpuPercent;
    private final Double memoryPercent;
    private final Long memoryUsedBytes;
    private final Long memoryTotalBytes;
    private final long storageBytes;
    private final long fileCount;
    private final long apiRequests;
    private final long apiErrors;

    public MonitorSample(
            Long sampledAtMs,
            Double cpuPercent,
            Double memoryPercent,
            Long memoryUsedBytes,
            Long memoryTotalBytes,
            long storageBytes,
            long fileCount,
            long apiRequests,
            long apiErrors) {
        this.sampledAtMs = sampledAtMs;
        this.cpuPercent = cpuPercent;
        this.memoryPercent = memoryPercent;
        this.memoryUsedBytes = memoryUsedBytes;
        this.memoryTotalBytes = memoryTotalBytes;
        this.storageBytes = storageBytes;
        this.fileCount = fileCount;
        this.apiRequests = apiRequests;
        this.apiErrors = apiErrors;
    }

    public Long getSampledAtMs() {
        return sampledAtMs;
    }

    public Double getCpuPercent() {
        return cpuPercent;
    }

    public Double getMemoryPercent() {
        return memoryPercent;
    }

    public Long getMemoryUsedBytes() {
        return memoryUsedBytes;
    }

    public Long getMemoryTotalBytes() {
        return memoryTotalBytes;
    }

    public long getStorageBytes() {
        return storageBytes;
    }

    public long getFileCount() {
        return fileCount;
    }

    public long getApiRequests() {
        return apiRequests;
    }

    public long getApiErrors() {
        return apiErrors;
    }
}
