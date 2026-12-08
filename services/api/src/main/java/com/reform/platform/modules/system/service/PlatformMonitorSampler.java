package com.reform.platform.modules.system.service;

import com.reform.platform.modules.system.entity.MonitorSample;
import com.reform.platform.modules.system.mapper.PlatformMonitorMapper;
import java.lang.management.ManagementFactory;
import java.time.Instant;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

@Service
public class PlatformMonitorSampler {
    private static final Logger LOG = LoggerFactory.getLogger(PlatformMonitorSampler.class);
    private final PlatformMonitorMapper mapper;
    private final PlatformRequestMetrics requests;
    private final boolean enabled;

    public PlatformMonitorSampler(
            PlatformMonitorMapper mapper,
            PlatformRequestMetrics requests,
            @Value("${app.monitor.enabled:true}") boolean enabled) {
        this.mapper = mapper;
        this.requests = requests;
        this.enabled = enabled;
    }

    @Scheduled(initialDelay = 1500, fixedDelay = 60000)
    public void scheduled() {
        if (!enabled) return;
        try {
            sample();
        } catch (RuntimeException error) {
            LOG.warn("平台监控采样暂不可用 ({})", error.getClass().getSimpleName());
        }
    }

    public synchronized void sample() {
        long now = Instant.now().toEpochMilli() / 60000 * 60000;
        if (mapper.selectCount(
                        com.baomidou.mybatisplus.core.toolkit.Wrappers.<MonitorSample>query()
                                .eq("sampled_at_ms", now))
                > 0) return;
        Double cpu = null;
        Double memory = null;
        Long used = null;
        Long total = null;
        if (ManagementFactory.getOperatingSystemMXBean()
                instanceof com.sun.management.OperatingSystemMXBean host) {
            double load = host.getCpuLoad();
            if (Double.isFinite(load) && load >= 0 && load <= 1) cpu = load * 100;
            long capacity = host.getTotalMemorySize();
            long free = host.getFreeMemorySize();
            if (capacity > 0 && free >= 0 && free <= capacity) {
                total = capacity;
                used = capacity - free;
                memory = used * 100.0 / capacity;
            }
        }
        var storage = mapper.storage();
        var counts = requests.drain();
        try {
            mapper.insert(
                    new MonitorSample(
                            now,
                            cpu,
                            memory,
                            used,
                            total,
                            storage.bytes(),
                            storage.files(),
                            counts.requests(),
                            counts.errors()));
        } catch (RuntimeException error) {
            requests.restore(counts);
            throw error;
        }
        mapper.deleteBefore(now - 45L * 86400000);
    }
}
