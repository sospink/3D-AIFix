package com.reform.platform.modules.exhibit.service;

import com.reform.platform.common.Values;
import com.reform.platform.infrastructure.storage.ObjectStorageService;
import com.reform.platform.modules.auth.service.Access;
import com.reform.platform.modules.exhibit.domain.*;
import com.reform.platform.modules.exhibit.dto.ExhibitCommands.*;
import com.reform.platform.modules.exhibit.entity.*;
import com.reform.platform.modules.exhibit.mapper.*;
import com.reform.platform.modules.exhibit.mapper.ExhibitMapper.Source;
import com.reform.platform.modules.exhibit.vo.ExhibitVersionView;
import com.reform.platform.modules.project.service.DownloadPolicyService;
import java.security.*;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import org.springframework.transaction.support.*;

@Service
@Transactional(isolation = Isolation.READ_COMMITTED)
public class ExhibitService {
    private final ExhibitMapper versions;
    private final ExhibitFileMapper files;
    private final Access access;
    private final DownloadPolicyService policies;
    private final ObjectStorageService storage;
    private final ObjectProvider<ExhibitPublishGuard> guards;

    public ExhibitService(
            ExhibitMapper versions,
            ExhibitFileMapper files,
            Access access,
            DownloadPolicyService policies,
            ObjectStorageService storage,
            ObjectProvider<ExhibitPublishGuard> guards) {
        this.versions = versions;
        this.files = files;
        this.access = access;
        this.policies = policies;
        this.storage = storage;
        this.guards = guards;
    }

    public record Catalogue(
            String currentId,
            int headRevision,
            ExhibitVersionView draft,
            List<ExhibitVersionView> versions,
            ExhibitVersionView currentVersion,
            long total,
            int page,
            int size) {}

    public record Lookup(String archiveId, String draftId) {}

    public record Content(String type, byte[] data) {}

    public record Download(String type, long size, java.io.InputStream stream) {}

    public Lookup lookup(String project, String version, String actor) {
        access.view(project, actor);
        String id = versions.lookup(project, version);
        if (id == null) return new Lookup(null, null);
        var source = source(id, actor, false);
        var draft = versions.draft(source.archiveId(), actor);
        return new Lookup(id, draft == null ? null : draft.id);
    }

    public Catalogue list(String id, String actor) {
        return list(id, actor, 1, 8);
    }

    public Catalogue list(String id, String actor, int page, int size) {
        Values.page(page);
        Values.size(size);
        Source src = source(id, actor, false);
        var head = versions.head(id);
        var draft = versions.draft(id, actor);
        boolean editable =
                Set.of("OWNER", "EDITOR").contains(access.projectRole(src.projectId(), actor));
        return new Catalogue(
                head == null ? null : head.currentId(),
                head == null ? 0 : head.revision(),
                draft != null && editable ? view(draft, src) : null,
                versions.published(id, size, (page - 1) * size).stream()
                        .map(v -> view(v, src))
                        .toList(),
                head == null || head.currentId() == null
                        ? null
                        : view(required(head.currentId()), src),
                versions.countPublished(id),
                page,
                size);
    }

    public ExhibitVersionView create(String id, String actor) {
        var src = source(id, actor, true);
        var draft = versions.draft(id, actor);
        if (draft != null) return view(draft, src);
        if (src.previewId() == null) throw Values.conflict("采用版本缺少 GLB 预览");
        var head = versions.head(id);
        if (head == null) versions.insertHead(id);
        var row =
                head == null || head.currentId() == null
                        ? new ExhibitRow()
                        : required(head.currentId());
        row.id = UUID.randomUUID().toString();
        row.archiveId = id;
        row.projectId = src.projectId();
        row.sourceVersionId = src.sourceVersionId();
        row.status = "DRAFT";
        row.createdBy = actor;
        row.draftOwner = actor;
        row.createdAt = Timestamp.from(Instant.now());
        row.revision = 0;
        if (row.motion == null) row.motion = "STATIC";
        if (row.title == null) row.title = src.title();
        versions.insert(row);
        access.audit(actor, "EXHIBIT_DRAFT_CREATED", row.id);
        return view(row, src);
    }

    public ExhibitVersionView get(String id, String actor) {
        var row = required(id);
        var src = source(row.archiveId, actor, false);
        if ("DRAFT".equals(row.status)
                && (!actor.equals(row.draftOwner)
                        || !Set.of("OWNER", "EDITOR")
                                .contains(access.projectRole(row.projectId, actor))))
            throw Values.missing();
        return view(row, src);
    }

    public ExhibitVersionView authorizeDraft(String id, String actor, int revision) {
        var row = lockedDraft(id, actor, revision);
        return view(row, versions.source(row.archiveId));
    }

    public ExhibitVersionView edit(String id, String actor, Edit cmd) {
        var row = lockedDraft(id, actor, cmd.revision());
        row.title = cmd.title().strip();
        if (!Set.of("STATIC", "TURNTABLE", "ANIMATION").contains(cmd.motion()))
            throw Values.bad("未知展示动作");
        if ("ANIMATION".equals(cmd.motion()) && !animated(row))
            throw Values.conflict("模型缺少可播放的骨骼动画");
        row.motion = cmd.motion();
        row.sceneJson = encodeScene(cmd.scene());
        return persist(row);
    }

    public ExhibitVersionView applyScene(
            String id, String actor, int revision, ExhibitScene scene) {
        var row = lockedDraft(id, actor, revision);
        row.sceneJson = encodeScene(scene);
        return persist(row);
    }

    private static String encodeScene(ExhibitScene scene) {
        return scene == null ? null : Values.encode(ExhibitScene.validate(scene));
    }

    public Catalogue release(String id, String actor, Release cmd, boolean restore) {
        var original = required(id);
        var src = source(original.archiveId, actor, true);
        var row = required(id);
        var head = versions.head(row.archiveId);
        boolean sameCommittedRelease =
                head != null
                        && id.equals(head.currentId())
                        && "PUBLISHED".equals(row.status)
                        && head.revision() == cmd.headRevision() + 1
                        && (restore
                                ? row.revision == cmd.revision()
                                : row.revision == cmd.revision() + 1
                                        && actor.equals(row.createdBy));
        if (sameCommittedRelease) return list(row.archiveId, actor);
        if (head == null || head.revision() != cmd.headRevision() || row.revision != cmd.revision())
            throw Values.conflict("展示版本已变更，请刷新后重试");
        if (restore) {
            if (!"PUBLISHED".equals(row.status)) throw Values.conflict("只有已发布版本可以恢复");
            if (id.equals(head.currentId())) return list(row.archiveId, actor);
        } else {
            assertDraft(row, actor, cmd.revision());
            guards.orderedStream().forEach(g -> g.checkPublishable(id));
            if (row.modelFileId == null && src.previewId() == null)
                throw Values.conflict("展示模型尚未就绪");
            if ("ANIMATION".equals(row.motion) && !animated(row)) throw Values.conflict("动作模型未就绪");
            ExhibitScene layout =
                    row.sceneJson == null
                            ? null
                            : Values.JSON.readValue(row.sceneJson, ExhibitScene.class);
            String frozen = Values.encode(ExhibitScene.freeze(layout, cmd.camera()));
            if (versions.freeze(id, row.revision, frozen) != 1) throw Values.conflict("草稿已变更");
        }
        if (versions.advanceHead(row.archiveId, id, head.revision()) != 1)
            throw Values.conflict("另一版本已发布，请刷新");
        access.audit(actor, restore ? "EXHIBIT_RESTORED" : "EXHIBIT_PUBLISHED", id);
        return list(row.archiveId, actor);
    }

    public ExhibitVersionView attachGenerated(
            String id, String actor, int revision, String kind, byte[] bytes) {
        return attachFile(id, actor, revision, kind, bytes, MotionSource.NONE);
    }

    public ExhibitVersionView attachMotion(String id, String actor, int revision, byte[] bytes) {
        return attachFile(id, actor, revision, "MODEL", bytes, MotionSource.WORKER);
    }

    ExhibitVersionView attachPresetMotion(String id, String actor, int revision, byte[] bytes) {
        return attachFile(id, actor, revision, "MODEL", bytes, MotionSource.PRESET);
    }

    private enum MotionSource {
        NONE,
        WORKER,
        PRESET
    }

    private ExhibitVersionView attachFile(
            String id, String actor, int revision, String kind, byte[] bytes, MotionSource motion) {
        var row = lockedDraft(id, actor, revision);
        if ("REFERENCE".equals(kind)) policies.require(row.projectId, "REFERENCE", actor);
        boolean playMotion = motion != MotionSource.NONE;
        var inspected =
                motion == MotionSource.PRESET
                        ? ExhibitPayload.inspectTurntable(bytes)
                        : ExhibitPayload.inspect(kind, bytes);
        if (playMotion && !inspected.animated()) throw Values.bad("合并产物缺少可播放的骨骼动作");
        var file = new ExhibitFile();
        file.id = UUID.randomUUID().toString();
        file.archiveId = row.archiveId;
        file.originalExhibitId = id;
        file.kind = kind;
        file.contentType = inspected.contentType();
        file.animated = inspected.animated();
        file.byteSize = bytes.length;
        file.sha256 = sha(bytes);
        file.objectKey = "exhibits/" + row.projectId + "/" + id + "/" + file.id;
        file.createdAt = Timestamp.from(Instant.now());
        files.insert(file);
        TransactionSynchronizationManager.registerSynchronization(
                new TransactionSynchronization() {
                    @Override
                    public void afterCompletion(int status) {
                        if (status == STATUS_ROLLED_BACK) storage.delete(file.objectKey);
                    }
                });
        storage.put(file.objectKey, bytes, file.contentType);
        switch (kind) {
            case "MODEL" -> {
                row.modelFileId = file.id;
                if (playMotion) row.motion = "ANIMATION";
                else if (!file.animated && "ANIMATION".equals(row.motion)) row.motion = "STATIC";
            }
            case "REFERENCE" -> row.referenceFileId = file.id;
            case "COVER" -> row.coverFileId = file.id;
            default -> throw Values.bad("未知展示文件类型");
        }
        access.audit(actor, "EXHIBIT_FILE_" + kind, file.id);
        return persist(row);
    }

    public byte[] readInput(String id, String actor, int revision, String kind) {
        var row = lockedDraft(id, actor, revision);
        return switch (kind) {
            case "MODEL", "SOURCE" -> {
                if ("MODEL".equals(kind) && row.modelFileId != null)
                    yield content(id, row.modelFileId, actor).data();
                var src = versions.source(row.archiveId);
                if (src.objectKey() == null) throw Values.missing();
                yield storage.get(src.objectKey());
            }
            case "REFERENCE" -> {
                if (row.referenceFileId == null) throw Values.bad("请先选择参考图");
                yield content(id, row.referenceFileId, actor).data();
            }
            default -> throw Values.bad("未知生成输入");
        };
    }

    public Content content(String id, String fileId, String actor) {
        var file = downloadable(id, fileId, actor);
        byte[] bytes = storage.get(file.objectKey);
        if (bytes.length != file.byteSize || !file.sha256.equals(sha(bytes)))
            throw Values.conflict("展示文件完整性检查失败");
        return new Content(file.contentType, bytes);
    }

    public Download download(String id, String fileId, String actor) {
        var file = downloadable(id, fileId, actor);
        return new Download(file.contentType, file.byteSize, storage.open(file.objectKey));
    }

    private ExhibitFile downloadable(String id, String fileId, String actor) {
        var row = required(id);
        source(row.archiveId, actor, false);
        if ("DRAFT".equals(row.status)
                && (!actor.equals(row.draftOwner)
                        || !Set.of("OWNER", "EDITOR")
                                .contains(access.projectRole(row.projectId, actor))))
            throw Values.missing();
        if (!fileId.equals(row.modelFileId)
                && !fileId.equals(row.referenceFileId)
                && !fileId.equals(row.coverFileId)) throw Values.missing();
        var file = files.selectById(fileId);
        if (file == null || !row.archiveId.equals(file.archiveId)) throw Values.missing();
        if ("REFERENCE".equals(file.kind)) policies.require(row.projectId, "REFERENCE", actor);
        return file;
    }

    private ExhibitVersionView persist(ExhibitRow row) {
        if (versions.saveDraft(row, row.revision) != 1) throw Values.conflict("草稿已变更");
        row.revision++;
        return view(row, versions.source(row.archiveId));
    }

    private ExhibitRow lockedDraft(String id, String actor, int revision) {
        var prior = required(id);
        source(prior.archiveId, actor, true);
        var row = required(id);
        assertDraft(row, actor, revision);
        return row;
    }

    private void assertDraft(ExhibitRow row, String actor, int revision) {
        if (!actor.equals(row.createdBy)) throw Values.forbidden();
        if (!"DRAFT".equals(row.status) || row.revision != revision)
            throw Values.conflict("草稿已变更或已发布，请刷新");
    }

    private Source source(String id, String actor, boolean edit) {
        Source s = versions.source(id);
        if (s == null) throw Values.missing();
        if (edit) access.edit(s.projectId(), actor);
        else access.view(s.projectId(), actor);
        policies.requireCategories(s.projectId(), Set.of("ARCHIVE", "CANDIDATE"), actor);
        return s;
    }

    void authorizeInventory(String archive, String actor) {
        source(archive, actor, false);
    }

    private ExhibitRow required(String id) {
        var row = versions.selectById(id);
        if (row == null) throw Values.missing();
        return row;
    }

    private boolean animated(ExhibitRow row) {
        if (row.modelFileId == null) return false;
        var file = files.selectById(row.modelFileId);
        return file != null && file.animated;
    }

    private ExhibitVersionView view(ExhibitRow row, Source src) {
        return new ExhibitVersionView(
                row.id,
                row.archiveId,
                row.projectId,
                row.sourceVersionId,
                row.createdBy,
                row.title,
                row.status,
                row.revision,
                row.motion,
                row.sceneJson == null
                        ? null
                        : Values.JSON.readValue(row.sceneJson, ExhibitScene.class),
                row.modelFileId != null
                        ? url(row, row.modelFileId)
                        : src.previewId() == null
                                ? null
                                : "/api/v1/files/" + src.previewId() + "/content",
                url(row, row.coverFileId),
                url(row, row.referenceFileId),
                row.createdAt.toInstant(),
                animated(row));
    }

    private String url(ExhibitRow row, String fid) {
        return fid == null ? null : "/api/v1/exhibits/" + row.id + "/files/" + fid + "/content";
    }

    private static String sha(byte[] data) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(data));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }
}
