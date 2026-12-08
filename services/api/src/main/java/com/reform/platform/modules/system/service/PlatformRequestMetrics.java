package com.reform.platform.modules.system.service;

import org.springframework.stereotype.Component;

/** Both counters are drained atomically, keeping failures a subset of requests. */
@Component
public class PlatformRequestMetrics {
    public record Counts(long requests, long errors) {}

    private long requests;
    private long errors;

    public synchronized void record(boolean error) {
        requests++;
        if (error) errors++;
    }

    public synchronized Counts drain() {
        Counts result = new Counts(requests, errors);
        requests = 0;
        errors = 0;
        return result;
    }

    public synchronized void restore(Counts value) {
        requests += value.requests();
        errors += value.errors();
    }
}
