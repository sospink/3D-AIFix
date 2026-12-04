package com.reform.platform.storage;
import java.net.URI;
public interface ObjectStorageService {
  String status();
  URI presignUpload(String key);
  boolean probe();
}
