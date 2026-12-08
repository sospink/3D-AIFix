package com.reform.platform.infrastructure.storage;

import java.net.URI;

public interface ObjectStorageService {
    String status();

    URI presignUpload(String key);

    boolean probe();

    void put(String key, byte[] data, String contentType);

    byte[] get(String key);

    default java.io.InputStream open(String key) {
        return new java.io.ByteArrayInputStream(get(key));
    }

    default void put(
            String key,
            org.springframework.core.io.InputStreamSource source,
            long size,
            String contentType)
            throws java.io.IOException {
        try (var input = source.getInputStream()) {
            put(key, input.readAllBytes(), contentType);
        }
    }

    void delete(String key);
}
