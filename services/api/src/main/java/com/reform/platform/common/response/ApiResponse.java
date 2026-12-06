package com.reform.platform.common.response;

/** Public envelope; component name deliberately retains the existing wire contract. */
public record ApiResponse<T>(T data) {}
