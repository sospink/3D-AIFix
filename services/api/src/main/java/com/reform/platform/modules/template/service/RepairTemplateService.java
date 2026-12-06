package com.reform.platform.modules.template.service;

import com.reform.platform.common.Values;
import com.reform.platform.modules.auth.service.Access;
import com.reform.platform.modules.template.entity.RepairTemplateEntity;
import com.reform.platform.modules.template.entity.RepairTemplateRevisionEntity;
import com.reform.platform.modules.template.mapper.RepairTemplateMapper;
import java.math.BigInteger;
import java.sql.Timestamp;
import java.text.Normalizer;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Project-owned text recipes. No mesh IDs, files, algorithm parameters or approvals are reusable.
 */
@Service
public class RepairTemplateService {
    private static final Set<String> FIELDS =
            Set.of("name", "description", "goal", "constraints", "enabled");
    private final RepairTemplateMapper mapper;
    private final Access access;

    public RepairTemplateService(RepairTemplateMapper mapper, Access access) {
        this.mapper = mapper;
        this.access = access;
    }

    @Transactional(readOnly = true)
    public Map<String, Object> list(
            String project, String user, String q, String enabled, int page, int size) {
        access.view(project, user);
        Values.page(page);
        Values.size(size);
        Boolean enabledFilter = null;
        if (enabled != null && !enabled.isBlank()) {
            if (!Set.of("true", "false").contains(enabled))
                throw Values.bad("enabled仅支持true或false");
            enabledFilter = Boolean.valueOf(enabled);
        }
        long total = mapper.countMatching(project, Values.like(q), enabledFilter);
        var rows =
                mapper.findMatching(
                        project, Values.like(q), enabledFilter, size, (page - 1) * size);
        return Values.page(
                rows.stream().map(RepairTemplateService::view).toList(), total, page, size);
    }

    @Transactional(readOnly = true)
    public Map<String, Object> get(String project, String id, String user) {
        access.view(project, user);
        return view(row(project, id, false, false));
    }

    @Transactional(readOnly = true)
    public Map<String, Object> revisions(
            String project, String id, String user, int page, int size) {
        access.view(project, user);
        Values.page(page);
        Values.size(size);
        row(project, id, true, false);
        long total = mapper.countRevisions(id, project);
        var rows = mapper.findRevisions(id, project, size, (page - 1) * size);
        return Values.page(
                rows.stream().map(item -> Values.object(item.get("snapshot_json"))).toList(),
                total,
                page,
                size);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Map<String, Object> create(String project, Map<String, Object> input, String user) {
        access.edit(project, user);
        fields(input, false);
        String name = text(input.get("name"), 80, true, "模板名称"),
                goal = text(input.get("goal"), 1600, true, "目标配方");
        String description = text(input.get("description"), 500, false, "模板说明"),
                constraints = text(input.get("constraints"), 300, false, "约束提示");
        boolean enabled = input.containsKey("enabled") ? bool(input.get("enabled")) : true;
        String key = nameKey(name);
        uniqueName(project, key, null);
        String id = UUID.randomUUID().toString();
        Timestamp time = now();
        var recipe = new RepairTemplateEntity();
        recipe.id = id;
        recipe.projectId = project;
        recipe.name = name;
        recipe.nameKey = key;
        recipe.description = description;
        recipe.goal = goal;
        recipe.constraintsText = constraints;
        recipe.enabled = enabled;
        recipe.revision = 1;
        recipe.deleted = false;
        recipe.createdBy = user;
        recipe.updatedBy = user;
        recipe.createdAt = time;
        recipe.updatedAt = time;
        mapper.insert(recipe);
        var result = view(row(project, id, false, false));
        record(result);
        access.audit(user, "REPAIR_TEMPLATE_CREATED", id);
        return result;
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Map<String, Object> update(
            String project, String id, Map<String, Object> input, String user) {
        access.edit(project, user);
        fields(input, true);
        int expected = revision(input.get("revision"));
        var current = row(project, id, false, true);
        int currentRevision = ((Number) current.get("revision")).intValue();
        if (expected != currentRevision) throw Values.conflict("模板已更新，请重新读取后再保存");
        String name =
                input.containsKey("name")
                        ? text(input.get("name"), 80, true, "模板名称")
                        : current.get("name").toString();
        String goal =
                input.containsKey("goal")
                        ? text(input.get("goal"), 1600, true, "目标配方")
                        : current.get("goal").toString();
        String description =
                input.containsKey("description")
                        ? text(input.get("description"), 500, false, "模板说明")
                        : current.get("description").toString();
        String constraints =
                input.containsKey("constraints")
                        ? text(input.get("constraints"), 300, false, "约束提示")
                        : current.get("constraints_text").toString();
        boolean enabled =
                input.containsKey("enabled")
                        ? bool(input.get("enabled"))
                        : (Boolean) current.get("enabled");
        String key = nameKey(name);
        uniqueName(project, key, id);
        int changed =
                mapper.updateRecipe(
                        name,
                        key,
                        description,
                        goal,
                        constraints,
                        enabled,
                        user,
                        now(),
                        id,
                        project,
                        expected);
        if (changed != 1) throw Values.conflict("模板已更新，请重新读取后再保存");
        var result = view(row(project, id, false, false));
        record(result);
        access.audit(user, "REPAIR_TEMPLATE_UPDATED", id);
        return result;
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void delete(String project, String id, Object expected, String user) {
        access.edit(project, user);
        int revision = revision(expected);
        var current = row(project, id, false, true);
        if (((Number) current.get("revision")).intValue() != revision)
            throw Values.conflict("模板已更新，请重新读取后再删除");
        if (mapper.softDelete(user, now(), id, project, revision) != 1)
            throw Values.conflict("模板已更新，请重新读取后再删除");
        record(view(row(project, id, true, false)));
        access.audit(user, "REPAIR_TEMPLATE_DELETED", id);
    }

    /** Called inside the asset planning transaction after edit/project locks are acquired. */
    public Map<String, Object> snapshotForPlan(
            String project, String id, Object expected, String user) {
        if (id == null && expected == null) return null;
        if (id == null || expected == null || id.isBlank() || id.length() > 64)
            throw Values.bad("templateId和templateRevision必须成对提供");
        int revision = revision(expected);
        access.edit(project, user);
        var current = row(project, id, false, true);
        if (!Boolean.TRUE.equals(current.get("enabled"))) throw Values.conflict("模板已停用，请选择启用的模板");
        if (((Number) current.get("revision")).intValue() != revision)
            throw Values.conflict("模板版本已更新，请重新应用模板");
        var snapshot = new LinkedHashMap<>(view(current));
        snapshot.remove("deleted");
        snapshot.put("source", "PROJECT_TEMPLATE");
        return snapshot;
    }

    public static int revision(Object value) {
        if (!(value instanceof Integer || value instanceof Long || value instanceof BigInteger))
            throw Values.bad("revision必须为正JSON整数");
        try {
            int revision = new BigInteger(value.toString()).intValueExact();
            if (revision < 1 || revision >= Integer.MAX_VALUE) throw new ArithmeticException();
            return revision;
        } catch (ArithmeticException error) {
            throw Values.bad("revision超出允许范围");
        }
    }

    public static int revisionParameter(String value) {
        if (value == null || !value.matches("[1-9][0-9]{0,9}")) throw Values.bad("revision必须为正整数");
        return revision(new BigInteger(value));
    }

    private Map<String, Object> row(
            String project, String id, boolean includeDeleted, boolean lock) {
        var rows = mapper.findRecipe(project, id, includeDeleted, lock);
        if (rows.isEmpty()) throw Values.missing();
        return rows.getFirst();
    }

    private void uniqueName(String project, String key, String except) {
        var matches = mapper.lockNames(project, key);
        if (matches.stream().anyMatch(row -> !row.get("id").equals(except)))
            throw Values.conflict("本项目已有同名模板，请使用其他名称");
    }

    private void record(Map<String, Object> result) {
        var revision = new RepairTemplateRevisionEntity();
        revision.templateId = result.get("id").toString();
        revision.projectId = result.get("projectId").toString();
        revision.revision = ((Number) result.get("revision")).intValue();
        revision.snapshotJson = Values.encode(result);
        revision.recordedAt = now();
        mapper.insertRevision(revision);
    }

    private static Map<String, Object> view(Map<String, Object> row) {
        Map<String, Object> result = new LinkedHashMap<>();
        for (String field :
                List.of(
                        "id",
                        "project_id",
                        "name",
                        "description",
                        "goal",
                        "enabled",
                        "revision",
                        "deleted",
                        "created_by",
                        "updated_by")) result.putAll(Values.camel(Map.of(field, row.get(field))));
        result.put("constraints", row.get("constraints_text"));
        result.put("createdAt", isoTime(row.get("created_at")));
        result.put("updatedAt", isoTime(row.get("updated_at")));
        return result;
    }

    private static void fields(Map<String, Object> input, boolean update) {
        if (input == null
                || input.keySet().stream()
                        .anyMatch(
                                key ->
                                        !FIELDS.contains(key)
                                                && !(update && key.equals("revision"))))
            throw Values.bad("模板包含不允许的字段");
        if (update && input.keySet().stream().noneMatch(FIELDS::contains))
            throw Values.bad("至少提供一个模板修改字段");
    }

    private static String text(Object value, int max, boolean required, String label) {
        if (value == null) {
            if (required) throw Values.bad(label + "不能为空");
            return "";
        }
        if (!(value instanceof String text)
                || text.length() > max
                || required && text.isBlank()
                || text.indexOf('\u0000') >= 0) throw Values.bad(label + "不合法或长度超过" + max);
        return ((String) value).strip();
    }

    private static boolean bool(Object value) {
        if (!(value instanceof Boolean enabled)) throw Values.bad("enabled必须为布尔值");
        return (Boolean) value;
    }

    private static String nameKey(String value) {
        String normalized =
                Normalizer.normalize(value, Normalizer.Form.NFKC).toLowerCase(Locale.ROOT);
        try {
            return java.util.HexFormat.of()
                    .formatHex(
                            java.security.MessageDigest.getInstance("SHA-256")
                                    .digest(
                                            normalized.getBytes(
                                                    java.nio.charset.StandardCharsets.UTF_8)));
        } catch (java.security.NoSuchAlgorithmException error) {
            throw new IllegalStateException(error);
        }
    }

    private static String isoTime(Object value) {
        if (value instanceof Timestamp timestamp) return timestamp.toInstant().toString();
        if (value instanceof Instant instant) return instant.toString();
        if (value instanceof LocalDateTime time) return time.toInstant(ZoneOffset.UTC).toString();
        return value.toString();
    }

    private static Timestamp now() {
        return Timestamp.from(Instant.now());
    }
}
