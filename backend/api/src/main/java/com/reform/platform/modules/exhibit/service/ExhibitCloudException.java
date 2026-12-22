package com.reform.platform.modules.exhibit.service;

final class ExhibitCloudException extends RuntimeException {
    final boolean retryable;

    ExhibitCloudException(String code, boolean retryable) {
        super(code);
        this.retryable = retryable;
    }

    static String code(String code) {
        return code != null && code.matches("[A-Za-z0-9_-]{1,54}") ? code : "PROVIDER_ERROR";
    }
}
