package com.reform.platform.modules.blockchain.service;

import com.reform.platform.common.Values;
import com.reform.platform.modules.asset.domain.ModelLimits;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** The serialized payload is frozen once; receipts and mutable delivery state are excluded. */
public final class EvidencePayload {
    private EvidencePayload() {}

    public static String hash(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (java.security.NoSuchAlgorithmException error) {
            throw new IllegalStateException(error);
        }
    }

    public static String hash(String value) {
        return hash(value.getBytes(StandardCharsets.UTF_8));
    }

    public static String archiveKey(String id) {
        return hash("reform:archive:v1:" + id);
    }

    public static String assetKey(String id) {
        return hash("reform:asset:v1:" + id);
    }

    public static String text(Object value) {
        return value == null ? "" : value.toString();
    }

    public static boolean digest(String value) {
        return value != null && value.matches("[0-9a-f]{64}");
    }

    public record File(
            String id,
            String assetId,
            String versionId,
            String role,
            long size,
            String sha256,
            boolean reference) {}

    public static List<File> files(Map<String, Object> manifest) {
        String asset = text(Values.object(manifest.get("asset")).get("id"));
        if (asset.isBlank()) throw new IllegalArgumentException("Missing archive asset");
        var files = new LinkedHashMap<String, File>();
        for (String name : List.of("source", "input", "candidate"))
            addVersion(manifest.get(name), asset, files);
        if (manifest.get("ancestry") instanceof List<?> ancestry)
            for (Object version : ancestry) addVersion(version, asset, files);
        var context = Values.object(manifest.get("contextSnapshot"));
        if (context.get("references") instanceof List<?> refs)
            for (Object raw : refs) {
                var ref = Values.object(raw);
                if (ref.get("file") instanceof Map<?, ?>) {
                    String version = text(ref.get("assetVersionId"));
                    if (!version.equals(text(context.get("assetVersionId"))))
                        throw new IllegalArgumentException("Reference version mismatch");
                    add(
                            Values.object(ref.get("file")),
                            asset,
                            version,
                            "reference-image",
                            true,
                            files);
                }
            }
        if (files.isEmpty() || files.size() > 128)
            throw new IllegalArgumentException("Invalid archive files");
        return List.copyOf(files.values());
    }

    private static void addVersion(Object raw, String asset, Map<String, File> files) {
        var version = Values.object(raw);
        if (version.isEmpty()) return;
        String id = text(version.get("id"));
        if (id.isBlank() || !asset.equals(text(version.get("assetId"))))
            throw new IllegalArgumentException("Invalid archive version");
        if (version.get("files") instanceof List<?> list)
            for (Object item : list) {
                var file = Values.object(item);
                if (!asset.equals(text(file.get("assetId")))
                        || !id.equals(text(file.get("versionId"))))
                    throw new IllegalArgumentException("File relation mismatch");
                add(file, asset, id, text(file.get("role")), false, files);
            }
    }

    private static void add(
            Map<String, Object> row,
            String asset,
            String version,
            String role,
            boolean reference,
            Map<String, File> files) {
        String id = text(row.get("id")), sha = text(row.get("sha256"));
        if (id.isBlank()
                || version.isBlank()
                || !digest(sha)
                || !(row.get("byteSize") instanceof Number size)
                || size.longValue() < 0
                || size.longValue() > ModelLimits.ARTIFACT_BYTES)
            throw new IllegalArgumentException("Invalid file metadata");
        var value = new File(id, asset, version, role, size.longValue(), sha, reference);
        var previous = files.putIfAbsent((reference ? "ref:" : "file:") + id, value);
        if (previous != null && !previous.equals(value))
            throw new IllegalArgumentException("Inconsistent duplicate file");
    }

    public static String primaryHash(
            Map<String, Object> manifest, String versionName, String role) {
        var version = Values.object(manifest.get(versionName));
        var matches = new ArrayList<String>();
        if (version.get("files") instanceof List<?> rows)
            for (Object raw : rows) {
                var file = Values.object(raw);
                if (role.equals(file.get("role"))) matches.add(text(file.get("sha256")));
            }
        if (matches.size() != 1 || !digest(matches.getFirst()))
            throw new IllegalArgumentException("Missing or ambiguous primary model");
        return matches.getFirst();
    }

    public static String freeze(
            String archive,
            String project,
            String asset,
            String version,
            String decision,
            String actor,
            Map<String, Object> manifest) {
        files(manifest);
        var payload = new LinkedHashMap<String, Object>();
        payload.put("schemaVersion", 1);
        payload.put("kind", "REFORM_REPAIR_ARCHIVE_EVIDENCE");
        payload.put("hashAlgorithm", "SHA-256");
        payload.put("archiveId", archive);
        payload.put("projectId", project);
        payload.put("assetId", asset);
        payload.put("candidateVersionId", version);
        payload.put("decisionId", decision);
        payload.put("archivedBy", actor);
        payload.put("archivedAt", manifest.get("archivedAt"));
        payload.put("manifest", manifest);
        return Values.encode(payload);
    }
}
