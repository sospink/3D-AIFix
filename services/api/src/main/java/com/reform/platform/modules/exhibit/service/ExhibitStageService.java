package com.reform.platform.modules.exhibit.service;

import com.reform.platform.common.Values;
import com.reform.platform.infrastructure.storage.ObjectStorageService;
import com.reform.platform.modules.auth.service.Access;
import com.reform.platform.modules.exhibit.domain.ExhibitScene;
import com.reform.platform.modules.exhibit.dto.ExhibitStageProtocol.*;
import com.reform.platform.modules.exhibit.entity.ExhibitStage;
import com.reform.platform.modules.exhibit.mapper.ExhibitStageMapper;
import java.time.*;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ExhibitStageService {
    private static final Set<String> KINDS = Set.of("REFERENCE", "TEXTURE", "MOTION", "SCENE");
    private static final Set<String> TERMINAL = Set.of("FAILED", "CANCELLED", "SUCCEEDED");
    private static final ZoneId BUDGET_ZONE = ZoneId.of("Asia/Shanghai");
    private final ExhibitStageMapper db;
    private final ExhibitService exhibits;
    private final ExhibitCloudSettings settings;
    private final Access access;
    private final ObjectStorageService storage;

    public ExhibitStageService(
            ExhibitStageMapper db,
            ExhibitService exhibits,
            ExhibitCloudSettings settings,
            Access access,
            ObjectStorageService storage) {
        this.db = db;
        this.exhibits = exhibits;
        this.settings = settings;
        this.access = access;
        this.storage = storage;
    }

    private View view(ExhibitStage r) {
        return new View(
                r.id,
                r.versionId,
                r.revision,
                r.kind,
                r.status,
                r.providerId,
                r.errorCode,
                r.createdAt,
                r.updatedAt,
                r.resultFileId,
                r.sceneJson == null ? null : Values.JSON.readValue(r.sceneJson, ExhibitScene.class),
                !settings.preset() && resumable(r),
                r.preset);
    }

    private static boolean resumable(ExhibitStage r) {
        return !r.preset
                && "FAILED".equals(r.status)
                && !"TEXTURE_GEOMETRY_MISMATCH".equals(r.errorCode)
                && !"TEXTURE_GEOMETRY_UNSUPPORTED".equals(r.errorCode)
                && !"TEXTURE_SOURCE_CHANGED".equals(r.errorCode)
                && !r.createdAt.plus(Duration.ofHours(24)).isBefore(Instant.now())
                && (r.receipt != null
                        || (r.providerId != null && Set.of("TEXTURE", "MOTION").contains(r.kind)));
    }

    private ExhibitStage get(String id) {
        var r = db.selectById(id);
        if (r == null) throw Values.missing();
        return r;
    }

    public List<View> list(String version, String actor) {
        return page(version, actor, 1, 8, false).items();
    }

    private void authorizeHistory(String version, String actor) {
        var d = exhibits.get(version, actor);
        if (!actor.equals(d.createdBy())) throw Values.forbidden();
    }

    public record StagePage(List<View> items, long total, int page, int size) {}

    @Transactional(readOnly = true)
    public StagePage page(String version, String actor, int page, int size, boolean scenes) {
        authorizeHistory(version, actor);
        Values.page(page);
        Values.size(size);
        return new StagePage(
                db.history(version, scenes, size, (page - 1) * size).stream()
                        .map(this::view)
                        .toList(),
                db.countHistory(version, scenes),
                page,
                size);
    }

    @Transactional(readOnly = true)
    public List<View> activity(String version, String actor, List<String> pinned) {
        authorizeHistory(version, actor);
        if (pinned.size() > KINDS.size()) throw Values.bad("最多查询四份当前回执");
        var rows = new LinkedHashMap<String, View>();
        for (String kind : KINDS) addActivity(rows, db.latest(version, kind));
        addActivity(rows, db.activeRow(version));
        for (String id : pinned) {
            var row = db.selectById(id);
            if (row != null && version.equals(row.versionId) && actor.equals(row.actor))
                addActivity(rows, row);
        }
        return List.copyOf(rows.values());
    }

    private void addActivity(Map<String, View> rows, ExhibitStage row) {
        if (row != null) rows.putIfAbsent(row.id, view(row));
    }

    public View receiptByKey(String version, String key, String actor) {
        var draft = exhibits.get(version, actor);
        if (!actor.equals(draft.createdBy())) throw Values.forbidden();
        if (key == null || !key.matches("[A-Za-z0-9_-]{12,80}")) throw Values.bad("请求编号无效");
        var row = db.existing(version, key);
        if (row == null) return null;
        if (!actor.equals(row.actor)) throw Values.forbidden();
        return view(row);
    }

    @Transactional(readOnly = true)
    public Quota quota(String version, String actor) {
        var draft = exhibits.get(version, actor);
        if (!actor.equals(draft.createdBy())) throw Values.forbidden();
        return dailyQuota(actor);
    }

    private Quota dailyQuota(String actor) {
        LocalDate today = LocalDate.now(BUDGET_ZONE);
        Instant start = today.atStartOfDay(BUDGET_ZONE).toInstant();
        return new Quota(
                db.admittedSince(start, null),
                db.admittedSince(start, actor),
                null,
                today.plusDays(1).atStartOfDay(BUDGET_ZONE).toInstant());
    }

    @Transactional(isolation = org.springframework.transaction.annotation.Isolation.READ_COMMITTED)
    public View submit(String version, String actor, Submit cmd) {
        if (cmd == null
                || cmd.revision() == null
                || cmd.revision() < 0
                || !cmd.confirmed()
                || cmd.kind() == null
                || !KINDS.contains(cmd.kind())
                || cmd.idempotencyKey() == null
                || !cmd.idempotencyKey().matches("[A-Za-z0-9_-]{12,80}"))
            throw Values.bad("请确认制作要求并提交有效请求标识");
        String prompt = cmd.prompt() == null ? "" : cmd.prompt().strip();
        if (prompt.length() > 2000 || (!cmd.kind().equals("TEXTURE") && prompt.isBlank()))
            throw Values.bad("请填写 1–2000 字的生成要求");
        var d = exhibits.get(version, actor);
        db.lockGate();
        var old = db.existing(version, cmd.idempotencyKey());
        if (old != null) {
            if (!old.actor.equals(actor)
                    || old.revision != cmd.revision()
                    || !old.kind.equals(cmd.kind())
                    || !old.prompt.equals(prompt)) throw Values.conflict("请求标识已用于不同阶段");
            return view(old);
        }
        d = exhibits.authorizeDraft(version, actor, cmd.revision());
        boolean preset = settings.preset();
        if (cmd.preset() != null && cmd.preset() != preset)
            throw Values.conflict("制作模式已切换，请刷新后重新确认");
        settings.available(cmd.kind());
        if (Set.of("TEXTURE", "REFERENCE").contains(cmd.kind()) && d.referenceUrl() == null)
            throw Values.bad("请先保存参考图或模型截图");
        if (cmd.referenceFileId() != null
                && (d.referenceUrl() == null
                        || !Arrays.asList(d.referenceUrl().split("/"))
                                .contains(cmd.referenceFileId())))
            throw Values.conflict("参考图已变更，请刷新草稿");
        if (db.active(version) > 0) throw Values.conflict("已有生成阶段正在处理");
        var r = new ExhibitStage();
        r.id = UUID.randomUUID().toString();
        r.versionId = version;
        r.projectId = d.projectId();
        r.revision = cmd.revision();
        r.actor = actor;
        r.requestKey = cmd.idempotencyKey();
        r.kind = cmd.kind();
        r.prompt = prompt;
        r.preset = preset;
        r.quotaReleased = preset;
        r.status = !preset && r.kind.equals("MOTION") ? "CHECKING" : "QUEUED";
        r.createdAt = r.updatedAt = r.dueAt = millisecondNow();
        db.insert(r);
        access.audit(actor, preset ? "EXHIBIT_PRESET_SUBMIT" : "EXHIBIT_STAGE_SUBMIT", r.id);
        return view(r);
    }

    @Transactional
    public View cancel(String version, String id, String actor, Revision cmd) {
        if (cmd == null || cmd.revision() == null) throw Values.bad("缺少草稿修订号");
        exhibits.authorizeDraft(version, actor, cmd.revision());
        var r = db.lock(id);
        if (r == null || !r.versionId.equals(version)) throw Values.missing();
        if (TERMINAL.contains(r.status)) return view(r);
        set(r, "CANCELLED", 0);
        access.audit(actor, "EXHIBIT_STAGE_CANCEL", id);
        return view(r);
    }

    @Transactional
    public View resolve(String version, String id, String actor, Resolve cmd) {
        access.requireAdmin(actor);
        settings.requireCloud();
        if (cmd == null
                || cmd.providerId() == null
                || !cmd.providerId().matches("[0-9]{8,32}")
                || cmd.revision() == null) throw Values.bad("请输入已核对的腾讯任务编号");
        var r = get(id);
        if (!r.versionId.equals(version)) throw Values.missing();
        exhibits.authorizeDraft(version, r.actor, cmd.revision());
        r = db.lock(id);
        if (r.preset
                || !Set.of("MOTION", "TEXTURE").contains(r.kind)
                || !r.status.equals("UNKNOWN")
                || r.revision != cmd.revision()) throw Values.conflict("该阶段不可关联供应商任务");
        r.providerId = cmd.providerId();
        r.errorCode = null;
        set(r, "POLLING", 0);
        access.audit(actor, "EXHIBIT_STAGE_RECONCILE", id);
        return view(r);
    }

    @Transactional
    public ExhibitStage claim(boolean merge) {
        boolean preset = settings.preset();
        if (preset && merge) return null;
        if (!settings.enabled()) {
            // Only release work known not to have reached a supplier. Existing tickets resume when
            // enabled.
            db.failUnsubmittedWhenDisabled(millisecondNow());
            return null;
        }
        db.lockGate();
        var r = db.next(Instant.now(), merge, preset, db.occupied(preset) < settings.concurrency());
        if (r == null) return null;
        if (r.status.equals("SUBMITTING")) {
            r.errorCode = "SUBMISSION_OUTCOME_UNKNOWN";
            set(r, "UNKNOWN", 0);
            return null;
        }
        if (r.createdAt.plus(Duration.ofHours(24)).isBefore(Instant.now())) {
            r.errorCode = "STAGE_EXPIRED";
            set(r, "FAILED", 0);
            return null;
        }
        if (r.leaseToken != null && ++r.attempts >= 8) {
            r.errorCode = merge ? "MOTION_WORKER_UNAVAILABLE" : "WORKER_LEASE_EXHAUSTED";
            set(r, "FAILED", 0);
            return null;
        }
        if (r.status.equals("QUEUED")) r.status = "PREPARING";
        r.leaseToken = UUID.randomUUID().toString();
        r.dueAt = Instant.now().plusSeconds(merge ? 120 : 420);
        r.updatedAt = Instant.now();
        db.persist(r);
        return r;
    }

    private ExhibitStage lease(String id, String token) {
        var r = db.lock(id);
        if (r == null
                || token == null
                || !token.equals(r.leaseToken)
                || r.dueAt.isBefore(Instant.now())) throw Values.conflict("生成阶段租约已失效");
        return r;
    }

    // TIMESTAMP(3) can round sub-millisecond deadlines into the future on insert.
    private static Instant millisecondNow() {
        return Instant.ofEpochMilli(System.currentTimeMillis());
    }

    private void set(ExhibitStage r, String next, int delay) {
        if (("FAILED".equals(next) || "CANCELLED".equals(next))
                && Set.of("CHECKING", "QUEUED", "PREPARING").contains(r.status)
                && r.providerId == null
                && r.receipt == null) r.quotaReleased = true;
        r.status = next;
        r.updatedAt = millisecondNow();
        r.dueAt = r.updatedAt.plusSeconds(delay);
        r.leaseToken = null;
        db.persist(r);
    }

    /** Resume only external work with a durable receipt. Never re-submit a paid request here. */
    @Transactional
    public View resume(String version, String id, String actor, Revision cmd) {
        if (cmd == null || cmd.revision() == null) throw Values.bad("缺少草稿修订号");
        exhibits.authorizeDraft(version, actor, cmd.revision());
        settings.requireCloud();
        var r = db.lock(id);
        if (r == null || !version.equals(r.versionId)) throw Values.missing();
        if (r.revision != cmd.revision() || !resumable(r) || db.active(version) > 0)
            throw Values.conflict("请核对当前草稿及阶段状态");
        settings.available(r.kind);
        String next;
        if (r.receipt != null) next = "TRANSFERRING";
        else if (r.kind.equals("MOTION")
                && r.providerId != null
                && r.errorCode != null
                && r.errorCode.startsWith("MOTION_")) next = "MERGING";
        else if (r.providerId != null && Set.of("MOTION", "TEXTURE").contains(r.kind))
            next = "POLLING";
        else throw Values.conflict("没有可续查的供应商任务或转存地址");
        r.attempts = 0;
        r.errorCode = null;
        set(r, next, 0);
        access.audit(actor, "EXHIBIT_STAGE_RESUME", r.id);
        return view(r);
    }

    public byte[] input(ExhibitStage r, String kind) {
        return exhibits.readInput(r.versionId, r.actor, r.revision, kind);
    }

    @Transactional
    public void beforeSubmit(ExhibitStage stage) {
        exhibits.authorizeDraft(stage.versionId, stage.actor, stage.revision);
        settings.requireCloud();
        settings.available(stage.kind);
        var r = lease(stage.id, stage.leaseToken);
        if (r.preset || !r.status.equals("PREPARING")) throw Values.conflict("阶段已经提交");
        r.status = "SUBMITTING";
        r.sourceSha256 = stage.sourceSha256;
        r.referenceSha256 = stage.referenceSha256;
        r.updatedAt = Instant.now();
        r.dueAt = r.updatedAt.plusSeconds(320);
        db.persist(r);
    }

    @Transactional
    public void receipt(ExhibitStage stage, ExhibitProvider.Answer result) {
        var r = db.lock(stage.id);
        if (r != null && r.status.equals("CANCELLED")) {
            if (result.providerId() != null) {
                r.providerId = result.providerId();
                db.persist(r);
            }
            return;
        }
        r = lease(stage.id, stage.leaseToken);
        r.providerId = result.providerId();
        r.receipt = result.receipt();
        r.errorCode = null;
        r.attempts = 0;
        if (result.scene() != null) {
            r.sceneJson = Values.encode(ExhibitScene.validate(result.scene()));
            set(r, "SUCCEEDED", 0);
        } else if (r.receipt != null) set(r, "TRANSFERRING", 0);
        else set(r, "POLLING", 10);
    }

    @Transactional
    public void persistMotion(ExhibitStage stage, byte[] fbx) {
        var r = lease(stage.id, stage.leaseToken);
        if (!"TRANSFERRING".equals(r.status) || !"MOTION".equals(r.kind))
            throw Values.conflict("动作转存状态无效");
        if (fbx.length < 32
                || !new String(fbx, 0, 18, java.nio.charset.StandardCharsets.US_ASCII)
                        .startsWith("Kaydara FBX Binary")) throw Values.bad("供应商动作不是受支持的二进制 FBX");
        r.motionObjectKey = motionKey(r);
        r.motionByteSize = (long) fbx.length;
        r.motionSha256 = digest(fbx);
        storage.put(r.motionObjectKey, fbx, "application/octet-stream");
        r.attempts = 0;
        r.receipt = null;
        set(r, "MERGING", 0);
    }

    private static String motionKey(ExhibitStage r) {
        return "exhibits/" + r.projectId + "/motions/" + r.id + ".fbx";
    }

    static String digest(byte[] input) {
        try {
            return HexFormat.of()
                    .formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(input));
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    @Transactional
    public void complete(ExhibitStage stage, byte[] data) {
        exhibits.authorizeDraft(stage.versionId, stage.actor, stage.revision);
        var r = lease(stage.id, stage.leaseToken);
        if (!Set.of("MERGING", "TRANSFERRING").contains(r.status))
            throw Values.conflict("当前阶段无法接收产物");
        boolean motion = "MOTION".equals(r.kind);
        if (motion && !"MERGING".equals(r.status)) throw Values.conflict("动作尚未完成合并");
        storeResult(r, data);
    }

    /** The dispatcher computes outside this transaction. Recheck ownership and lease at commit. */
    @Transactional
    public void completePreset(ExhibitStage stage, byte[] data, ExhibitScene scene) {
        exhibits.authorizeDraft(stage.versionId, stage.actor, stage.revision);
        var r = lease(stage.id, stage.leaseToken);
        if (!settings.preset() || !r.preset || !"PREPARING".equals(r.status))
            throw Values.conflict("预置任务已失效");
        r.sourceSha256 = stage.sourceSha256;
        r.referenceSha256 = stage.referenceSha256;
        if ("SCENE".equals(r.kind)) {
            if (scene == null) throw Values.bad("缺少场景布局");
            r.sceneJson = Values.encode(ExhibitScene.validate(scene));
            r.errorCode = null;
            set(r, "SUCCEEDED", 0);
        } else {
            storeResult(r, data);
        }
        access.audit(r.actor, "EXHIBIT_PRESET_COMPLETE", r.id);
    }

    private void storeResult(ExhibitStage r, byte[] data) {
        boolean reference = "REFERENCE".equals(r.kind);
        boolean motion = "MOTION".equals(r.kind);
        if ("TEXTURE".equals(r.kind)) {
            byte[] source = input(r, "SOURCE");
            if (r.sourceSha256 == null || !r.sourceSha256.equals(digest(source)))
                throw new ExhibitCloudException("TEXTURE_SOURCE_CHANGED", false);
            TextureCoverage.verify(source, data);
        }
        var d =
                motion && r.preset
                        ? exhibits.attachPresetMotion(r.versionId, r.actor, r.revision, data)
                        : motion
                                ? exhibits.attachMotion(r.versionId, r.actor, r.revision, data)
                                : exhibits.attachGenerated(
                                        r.versionId,
                                        r.actor,
                                        r.revision,
                                        reference ? "REFERENCE" : "MODEL",
                                        data);
        String url = reference ? d.referenceUrl() : d.modelUrl();
        String[] segments = url.split("/");
        r.resultFileId = segments[segments.length - 2];
        r.receipt = null;
        r.errorCode = null;
        set(r, "SUCCEEDED", 0);
    }

    @Transactional
    public void problem(ExhibitStage stage, String code, boolean repeat) {
        var r = lease(stage.id, stage.leaseToken);
        r.errorCode = ExhibitCloudException.code(code);
        r.attempts++;
        if (r.status.equals("SUBMITTING") && repeat) {
            set(r, "PROVIDER_RATE_LIMITED".equals(code) ? "FAILED" : "UNKNOWN", 0);
            return;
        }
        if (repeat && r.attempts < 8) {
            set(r, r.status, Math.min(240, 5 * (1 << Math.min(r.attempts, 5))));
            return;
        }
        set(r, "FAILED", 0);
    }

    @Transactional
    public ExhibitStage workerStage(String id, String token) {
        var r = lease(id, token);
        if (!r.kind.equals("MOTION") || !Set.of("CHECKING", "MERGING").contains(r.status))
            throw Values.conflict("需要动作处理租约");
        return r;
    }

    @Transactional
    public void checked(String id, String token) {
        var r = workerStage(id, token);
        if (!"CHECKING".equals(r.status)) throw Values.conflict("动作适配已检查");
        exhibits.authorizeDraft(r.versionId, r.actor, r.revision);
        r.attempts = 0;
        set(r, "QUEUED", 0);
    }

    @Transactional
    public void workerHeartbeat(String id, String token) {
        var r = workerStage(id, token);
        r.updatedAt = Instant.now();
        r.dueAt = r.updatedAt.plusSeconds(120);
        db.persist(r);
    }

    public byte[] workerInput(String id, String token, String kind) {
        var stage = workerStage(id, token);
        if (!Set.of("SOURCE", "MODEL", "FBX").contains(kind)) throw Values.bad("输入类型无效");
        exhibits.authorizeDraft(stage.versionId, stage.actor, stage.revision);
        if (!kind.equals("FBX")) return input(stage, kind);
        if (!"MERGING".equals(stage.status)) throw Values.conflict("动作尚未生成");
        byte[] bytes = storage.get(motionKey(stage));
        if (stage.motionSha256 != null
                && (!stage.motionSha256.equals(digest(bytes))
                        || !Long.valueOf(bytes.length).equals(stage.motionByteSize)))
            throw Values.conflict("动作文件与供应商转存记录不一致");
        return bytes;
    }
}
