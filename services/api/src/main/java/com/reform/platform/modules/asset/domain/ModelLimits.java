package com.reform.platform.modules.asset.domain;

/** Single-file admission limit for source meshes, generated models and frozen file metadata. */
public final class ModelLimits {
    public static final long STANDARD_BYTES = 200L * 1024 * 1024;

    public static final long MAX_FILE_BYTES = 256L * 1024 * 1024;
    public static final long ARTIFACT_BYTES = 512L * 1024 * 1024;

    public static long sourceLimit(String format) {
        return (format.equals("glb") || format.equals("stl")) ? MAX_FILE_BYTES : STANDARD_BYTES;
    }

    private ModelLimits() {}
}
