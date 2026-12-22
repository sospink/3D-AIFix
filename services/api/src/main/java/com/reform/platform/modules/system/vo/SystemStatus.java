package com.reform.platform.modules.system.vo;

public record SystemStatus(
        String api,
        String database,
        String storage,
        String worker,
        String harness,
        String mode,
        boolean repairAvailable,
        boolean presetMode) {}
