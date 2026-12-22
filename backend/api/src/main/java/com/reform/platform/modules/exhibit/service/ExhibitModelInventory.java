package com.reform.platform.modules.exhibit.service;

import com.reform.platform.common.Values;
import com.reform.platform.infrastructure.storage.ObjectStorageService;
import com.reform.platform.modules.exhibit.domain.ModelFaceCount;
import com.reform.platform.modules.exhibit.mapper.ExhibitFileMapper;
import com.reform.platform.modules.exhibit.mapper.ExhibitMapper;
import java.io.IOException;
import java.util.*;
import org.springframework.stereotype.Service;

@Service
public class ExhibitModelInventory {
    public record Model(String fileId, String format, long bytes, Long faces, String downloadUrl) {}

    public record Inventory(Model delivery, Model textureSource, Model display) {}

    private final ExhibitService exhibits;
    private final ExhibitMapper versions;
    private final ExhibitFileMapper files;
    private final ObjectStorageService storage;
    private final Map<String, Long> counts =
            Collections.synchronizedMap(
                    new LinkedHashMap<>(128, .75f, true) {
                        protected boolean removeEldestEntry(Map.Entry<String, Long> eldest) {
                            return size() > 1024;
                        }
                    });

    public ExhibitModelInventory(
            ExhibitService exhibits,
            ExhibitMapper versions,
            ExhibitFileMapper files,
            ObjectStorageService storage) {
        this.exhibits = exhibits;
        this.versions = versions;
        this.files = files;
        this.storage = storage;
    }

    public Inventory read(String archive, String exhibit, String user) {
        exhibits.authorizeInventory(archive, user);
        Model delivery = null, preview = null;
        for (var file : versions.adoptedFiles(archive)) {
            if ("candidate".equals(file.role()) && delivery == null
                    || "preview".equals(file.role()) && preview == null) {
                Model model =
                        model(
                                file.id(),
                                file.format(),
                                file.byteSize(),
                                file.sha256(),
                                file.objectKey(),
                                "/api/v1/files/" + file.id() + "/content");
                if ("candidate".equals(file.role())) delivery = model;
                else preview = model;
            }
        }
        Model display = preview;
        if (exhibit != null) {
            var version = exhibits.get(exhibit, user);
            if (!archive.equals(version.archiveId())) throw Values.missing();
            var row = versions.selectById(exhibit);
            if (row.modelFileId != null) {
                var file = files.selectById(row.modelFileId);
                if (file == null || !archive.equals(file.archiveId) || !"MODEL".equals(file.kind))
                    throw Values.missing();
                display =
                        model(
                                file.id,
                                "glb",
                                file.byteSize,
                                file.sha256,
                                file.objectKey,
                                version.modelUrl());
            }
        }
        return new Inventory(delivery, preview, display);
    }

    private Model model(String id, String format, long bytes, String sha, String key, String url) {
        String cacheKey = format + ":" + bytes + ":" + sha;
        Long faces = counts.get(cacheKey);
        if (faces == null
                && Set.of("glb", "stl", "obj").contains(format.toLowerCase(Locale.ROOT))) {
            try (var input = storage.open(key)) {
                faces = ModelFaceCount.read(input, format, bytes);
                if (faces != null) counts.put(cacheKey, faces);
            } catch (IOException | RuntimeException ignored) {
                /* File remains downloadable when metadata is unavailable. */
            }
        }
        return new Model(id, format, bytes, faces, url);
    }
}
