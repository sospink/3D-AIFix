package com.reform.platform.modules.system.service;

import com.reform.platform.infrastructure.storage.ObjectStorageService;
import com.reform.platform.modules.asset.domain.ModelLimits;
import com.reform.platform.modules.system.mapper.SystemMapper;
import com.reform.platform.modules.system.vo.StorageProbe;
import com.reform.platform.modules.system.vo.SystemResources;
import com.reform.platform.modules.system.vo.SystemStatus;
import com.reform.platform.modules.vision.service.ReferenceVisionService;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

@Service
public class SystemService {
    private final SystemMapper database;
    private final ObjectStorageService storage;
    private final ReferenceVisionService vision;
    private final boolean harnessEnabled;
    private final String proxyKey;
    private final String proxyModel;
    private final boolean presetMode;

    public SystemService(
            SystemMapper database,
            ObjectStorageService storage,
            ReferenceVisionService vision,
            @Value("${app.harness-enabled:false}") boolean harnessEnabled,
            @Value("${AI_PROXY_API_KEY:}") String proxyKey,
            @Value("${AI_PROXY_MODEL:deepseek/deepseek-flash}") String proxyModel,
            @Value("${aifix.preset-mode:false}") boolean presetMode) {
        this.database = database;
        this.storage = storage;
        this.vision = vision;
        this.harnessEnabled = harnessEnabled;
        this.proxyKey = proxyKey;
        this.proxyModel = proxyModel;
        this.presetMode = presetMode;
    }

    public SystemStatus status() {
        boolean reachable;
        try {
            reachable = database.probe() == 1;
        } catch (Exception error) {
            reachable = false;
        }
        var since = Timestamp.from(Instant.now().minusSeconds(30));
        int workers = reachable ? database.activeWorkers(since, "%SYSTEM_PROBE%") : 0;
        int planners = reachable ? database.activeWorkers(since, "%AGENT_PLAN%") : 0;
        int repairs = reachable ? database.activeWorkers(since, "%REPAIR_MODEL%") : 0;
        String storageState = storage.status();
        return new SystemStatus(
                "UP",
                reachable ? "UP" : "DOWN",
                storageState,
                workers > 0 ? "UP" : "NOT_CONNECTED",
                !harnessEnabled ? "NOT_CONFIGURED" : planners > 0 ? "UP" : "NOT_CONNECTED",
                "PILOT",
                reachable && storageState.equals("UP") && repairs > 0,
                presetMode);
    }

    public StorageProbe probeStorage() {
        return new StorageProbe(storage.probe());
    }

    public SystemResources resources() {
        String provider = presetMode ? "preset" : "proxy";
        return new SystemResources(
                harnessEnabled,
                "CPU",
                List.of("obj", "stl", "glb", "ply", "zip"),
                ModelLimits.MAX_FILE_BYTES,
                Map.of(
                        provider,
                        new SystemResources.Provider(
                                presetMode || !proxyKey.isBlank(), proxyModel)),
                storage.status(),
                false,
                provider,
                proxyModel,
                vision.capabilities());
    }
}
