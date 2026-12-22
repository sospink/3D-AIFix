package com.reform.platform.modules.upload.domain;

/** Persisted session states; ALL is a list filter, not a persisted state. */
public enum UploadStatus {
    OPEN,
    COMPLETED,
    CANCELLED,
    EXPIRED;

    public boolean matches(Object value) {
        return name().equals(value);
    }
}
