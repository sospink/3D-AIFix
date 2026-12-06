package com.reform.platform.infrastructure.storage;

import java.net.URI;

public interface ObjectStorageService {
    String status();

    URI presignUpload(String key);

    boolean probe();

    void put(String key, byte[] data, String contentType);

    byte[] get(String key);

    void delete(String key);
}
