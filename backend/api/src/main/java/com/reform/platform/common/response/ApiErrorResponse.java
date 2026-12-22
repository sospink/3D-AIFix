package com.reform.platform.common.response;

/** Error envelope shared by MVC and the security filter chains. */
public record ApiErrorResponse(Error error) {
    public record Error(String code, String message, String requestId) {}
}
