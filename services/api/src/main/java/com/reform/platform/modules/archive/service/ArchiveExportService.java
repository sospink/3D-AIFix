package com.reform.platform.modules.archive.service;

import com.reform.platform.common.Values;
import com.reform.platform.modules.auth.service.Access;
import com.reform.platform.modules.blockchain.service.ArchiveEvidenceService;
import com.reform.platform.modules.project.service.DownloadPolicyService;
import com.reform.platform.modules.reference.service.VersionContextService;
import com.reform.platform.modules.repair.service.WorkflowService;
import com.reform.platform.modules.vision.service.ReferenceVisionService;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Semaphore;
import java.util.zip.Deflater;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/**
 * Packages only the immutable archive graph; current asset/template/context edits are irrelevant.
 */
@Service
public class ArchiveExportService {
    private final WorkflowService workflow;
    private final VersionContextService contexts;
    private final Access access;
    private final DownloadPolicyService downloads;
    private final ReferenceVisionService vision;
    private final ArchiveEvidenceService evidence;
    private final long maxBytes;
    private final int maxFiles;
    private final Semaphore slots = new Semaphore(2);

    public ArchiveExportService(
            WorkflowService workflow,
            VersionContextService contexts,
            Access access,
            DownloadPolicyService downloads,
            ReferenceVisionService vision,
            ArchiveEvidenceService evidence,
            @Value("${app.archive-export.max-bytes:536870912}") long maxBytes,
            @Value("${app.archive-export.max-files:128}") int maxFiles) {
        if (maxBytes < 1 || maxFiles < 1)
            throw new IllegalArgumentException("Invalid archive export limits");
        this.workflow = workflow;
        this.contexts = contexts;
        this.access = access;
        this.downloads = downloads;
        this.vision = vision;
        this.evidence = evidence;
        this.maxBytes = maxBytes;
        this.maxFiles = maxFiles;
    }

    private record FileSpec(
            String id,
            String version,
            String role,
            String name,
            String format,
            long size,
            String sha256,
            boolean reference) {}

    private record Graph(
            Map<String, Object> archive,
            Map<String, Object> manifest,
            List<FileSpec> files,
            long bytes,
            java.util.Set<String> requiredCategories) {}

    public Map<String, Object> info(String archiveId, String user) {
        var graph = graph(archiveId, user);
        var extras = evidence.exportExtras(archiveId, user);
        long extraBytes = extras.values().stream().mapToLong(bytes -> bytes.length).sum();
        return Map.of(
                "archiveId",
                archiveId,
                "fileCount",
                graph.files().size() + extras.size(),
                "totalBytes",
                graph.bytes() + extraBytes,
                "maxBytes",
                maxBytes,
                "maxFiles",
                maxFiles,
                "includesReferenceImages",
                graph.files().stream().anyMatch(FileSpec::reference),
                "snapshotOnly",
                true,
                "format",
                "zip",
                "supportingFileCount",
                extras.size(),
                "requiredCategories",
                DownloadPolicyService.CATEGORIES.stream()
                        .filter(graph.requiredCategories()::contains)
                        .toList());
    }

    /** Owned temporary file is removed on success, client disconnect, or any build failure. */
    public final class Bundle implements AutoCloseable {
        private final Path path;
        private boolean closed;

        private Bundle(Path path) {
            this.path = path;
        }

        public Path path() {
            return path;
        }

        @Override
        public synchronized void close() throws IOException {
            if (closed) return;
            closed = true;
            try {
                Files.deleteIfExists(path);
            } finally {
                slots.release();
            }
        }
    }

    public Bundle build(String archiveId, String user) {
        // Check authorization before consuming an export slot or touching object storage.
        var graph = graph(archiveId, user);
        if (!slots.tryAcquire())
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "归档导出繁忙，请稍后重试");
        Path target = null;
        try {
            target = privateTemporaryFile();
            var index = new ArrayList<Map<String, Object>>();
            var supporting = new ArrayList<Map<String, Object>>();
            var extras = evidence.exportExtras(archiveId, user);
            long extraBytes = extras.values().stream().mapToLong(bytes -> bytes.length).sum();
            if (extraBytes > maxBytes - graph.bytes()
                    || extras.size() > maxFiles - graph.files().size())
                throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "归档与存证材料超过导出上限");
            try (var zip =
                    new ZipOutputStream(Files.newOutputStream(target), StandardCharsets.UTF_8)) {
                zip.setLevel(Deflater.BEST_SPEED);
                entry(
                        zip,
                        "manifest.json",
                        Values.encode(graph.manifest()).getBytes(StandardCharsets.UTF_8));
                String assetId = text(graph.archive().get("assetId"));
                int ordinal = 0;
                for (var file : graph.files()) {
                    String path =
                            (file.reference() ? "references/" : "models/")
                                    + String.format(java.util.Locale.ROOT, "%04d", ++ordinal)
                                    + "-"
                                    + safeRole(file.role())
                                    + "."
                                    + file.format();
                    var entry = new ZipEntry(path);
                    entry.setTime(0);
                    zip.putNextEntry(entry);
                    try (var input =
                            file.reference()
                                    ? new java.io.ByteArrayInputStream(
                                            contexts.content(
                                                            assetId,
                                                            file.version(),
                                                            file.id(),
                                                            user)
                                                    .bytes())
                                    : workflow.download(file.id(), user).input()) {
                        var actual =
                                com.reform.platform.common.StreamDigest.copy(
                                        input, zip, file.size());
                        if (actual.size() != file.size() || !file.sha256().equals(actual.sha256()))
                            throw Values.conflict("归档关联文件完整性校验失败，未生成导出包");
                    } catch (ResponseStatusException e) {
                        throw e;
                    } catch (RuntimeException | IOException e) {
                        throw Values.conflict("归档关联文件暂不可用或完整性校验失败，未生成导出包");
                    }
                    zip.closeEntry();
                    var row = new LinkedHashMap<String, Object>();
                    row.put("path", path);
                    row.put("fileId", file.id());
                    row.put("assetVersionId", file.version());
                    row.put("originalName", file.name());
                    row.put("role", file.role());
                    row.put("byteSize", file.size());
                    row.put("sha256", file.sha256());
                    row.put("reference", file.reference());
                    index.add(row);
                }
                for (var extra : extras.entrySet()) {
                    entry(zip, extra.getKey(), extra.getValue());
                    supporting.add(
                            Map.of(
                                    "path",
                                    extra.getKey(),
                                    "byteSize",
                                    extra.getValue().length,
                                    "sha256",
                                    hash(extra.getValue())));
                }
                entry(
                        zip,
                        "bundle-index.json",
                        Values.encode(
                                        Map.of(
                                                "schemaVersion",
                                                1,
                                                "archiveId",
                                                archiveId,
                                                "source",
                                                "IMMUTABLE_ARCHIVE_SNAPSHOT",
                                                "totalBytes",
                                                graph.bytes() + extraBytes,
                                                "files",
                                                index,
                                                "supportingFiles",
                                                supporting))
                                .getBytes(StandardCharsets.UTF_8));
                entry(
                        zip,
                        "README.txt",
                        ("RE:FORM 归档交付包\n\n"
                                        + "manifest.json 为采用时保存的不可变流程快照。\n"
                                        + "bundle-index.json 记录包内路径、原始文件名、版本、SHA-256 与字节数。\n"
                                        + "models/ 包含当时关联的源文件、规范化输入、候选、补片、预览及报告；references/ 仅包含当时引用的图片。\n"
                                        + "原文件名仅作为索引信息保存，包内使用生成的安全路径。\n"
                                        + "文字参考、人工尺寸、目标、模板与决定保存在流程快照中，不能替代真实测量或完整真值。\n"
                                        + "网格闭合不代表恢复真实原貌；无真值时不可宣称形状精度，未检查项目请以质量报告为准。\n")
                                .getBytes(StandardCharsets.UTF_8));
            }
            // Re-check current membership before preparing the HTTP response. Reads remain valid on
            // archived projects.
            workflow.archive(archiveId, user);
            authorize(graph.archive(), graph.files(), user);
            access.audit(user, "ARCHIVE_EXPORT_PREPARED", text(graph.archive().get("assetId")));
            return new Bundle(target);
        } catch (IOException error) {
            remove(target);
            slots.release();
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "无法生成归档包，请稍后重试");
        } catch (RuntimeException error) {
            remove(target);
            slots.release();
            throw error;
        }
    }

    private Graph graph(String archiveId, String user) {
        var archive = workflow.archive(archiveId, user);
        var manifest = Values.object(archive.get("manifest"));
        String assetId = text(archive.get("assetId"));
        var files = new LinkedHashMap<String, FileSpec>();
        for (String key : List.of("source", "input", "candidate"))
            versionFiles(manifest.get(key), assetId, files);
        if (manifest.get("ancestry") instanceof List<?> ancestry)
            for (Object version : ancestry) versionFiles(version, assetId, files);
        var context = Values.object(manifest.get("contextSnapshot"));
        if (context.get("references") instanceof List<?> references) {
            String version = text(context.get("assetVersionId"));
            for (Object raw : references) {
                var ref = Values.object(raw);
                if (ref.get("file") instanceof Map<?, ?>) {
                    if (!version.equals(text(ref.get("assetVersionId"))))
                        throw Values.conflict("归档参考版本关系不完整");
                    add(files, Values.object(ref.get("file")), version, "reference-image", true);
                }
            }
        }
        if (files.isEmpty()) throw Values.conflict("此历史归档未记录文件清单，无法生成完整交付包");
        if (files.size() > maxFiles)
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "归档文件数量超过导出上限，请分别下载");
        long total = 0;
        for (var file : files.values()) {
            if (file.size() > maxBytes - total)
                throw new ResponseStatusException(
                        HttpStatus.PAYLOAD_TOO_LARGE, "归档文件总量超过导出上限，请分别下载");
            total += file.size();
        }
        var fileList = List.copyOf(files.values());
        var categories = authorize(archive, fileList, user);
        return new Graph(archive, manifest, fileList, total, categories);
    }

    private java.util.Set<String> authorize(
            Map<String, Object> archive, List<FileSpec> files, String user) {
        String project = text(archive.get("projectId")), asset = text(archive.get("assetId"));
        var categories = new java.util.HashSet<String>();
        categories.add("ARCHIVE");
        if (vision.hasVisionNotes(
                Values.object(Values.object(archive.get("manifest")).get("contextSnapshot"))
                        .get("references"))) categories.add("REFERENCE");
        // Classify actual current records, never trust a snapshot URL or role string as
        // authorization.
        for (var file : files) {
            var bound =
                    file.reference()
                            ? downloads.referenceCategory(asset, file.version(), file.id())
                            : downloads.fileCategory(file.id(), asset, file.version());
            if (!project.equals(bound.projectId())) throw Values.conflict("归档文件不属于当前项目");
            categories.add(bound.category());
        }
        // One current SQL snapshot checks all included categories together, before
        // any S3 read and after the complete ZIP has been assembled.
        downloads.requireCategories(project, categories, user);
        return java.util.Set.copyOf(categories);
    }

    private static void versionFiles(Object raw, String assetId, Map<String, FileSpec> files) {
        var version = Values.object(raw);
        if (version.isEmpty()) return;
        String id = text(version.get("id"));
        if (!assetId.equals(text(version.get("assetId")))) throw Values.conflict("归档版本来源不一致");
        if (version.get("files") instanceof List<?> list)
            for (Object item : list) {
                var file = Values.object(item);
                if (!assetId.equals(text(file.get("assetId")))
                        || !id.equals(text(file.get("versionId"))))
                    throw Values.conflict("归档文件版本关系不一致");
                add(files, file, id, text(file.get("role")), false);
            }
    }

    private static void add(
            Map<String, FileSpec> files,
            Map<String, Object> row,
            String version,
            String role,
            boolean reference) {
        String id = text(row.get("id")),
                format = text(row.get("format")),
                sha = text(row.get("sha256"));
        if (id.isBlank()
                || version.isBlank()
                || !format.matches("[a-z0-9]{1,10}")
                || !sha.matches("[0-9a-f]{64}")
                || !(row.get("byteSize") instanceof Number size)
                || size.longValue() < 0) throw Values.conflict("归档文件清单缺少有效大小或校验信息");
        var file =
                new FileSpec(
                        id,
                        version,
                        role,
                        text(row.get("name")),
                        format,
                        size.longValue(),
                        sha,
                        reference);
        var previous = files.putIfAbsent((reference ? "ref:" : "file:") + id, file);
        if (previous != null && !previous.equals(file)) throw Values.conflict("归档中同一文件的元信息不一致");
    }

    private static String text(Object value) {
        return value == null ? "" : value.toString();
    }

    private static String safeRole(String role) {
        return role.matches("[a-zA-Z0-9_-]{1,40}") ? role : "file";
    }

    private static String hash(byte[] value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value));
        } catch (java.security.NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    private static void entry(ZipOutputStream zip, String name, byte[] value) throws IOException {
        var entry = new ZipEntry(name);
        entry.setTime(0);
        zip.putNextEntry(entry);
        zip.write(value);
        zip.closeEntry();
    }

    private static Path privateTemporaryFile() throws IOException {
        if (java.nio.file.FileSystems.getDefault().supportedFileAttributeViews().contains("posix"))
            return Files.createTempFile(
                    "reform-archive-",
                    ".zip",
                    PosixFilePermissions.asFileAttribute(
                            PosixFilePermissions.fromString("rw-------")));
        return Files.createTempFile("reform-archive-", ".zip");
    }

    private static void remove(Path target) {
        if (target != null)
            try {
                Files.deleteIfExists(target);
            } catch (IOException ignored) {
            }
    }
}
