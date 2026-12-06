package com.reform.platform.modules.system.vo;

import java.util.List;
import java.util.Map;

/** Model route metadata contains configuration presence only, never credential values. */
public record SystemResources(
        boolean harnessEnabled,
        String geometryWorker,
        List<String> formats,
        long maxUploadBytes,
        Map<String, Provider> providers,
        String storage,
        boolean gpuConfigured,
        String activePlannerProvider,
        String activePlannerModel,
        Map<String, Object> referenceVision) {
    public record Provider(boolean configured, String model) {}
}
