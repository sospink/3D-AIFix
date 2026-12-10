package com.reform.platform.modules.project.service;

import com.reform.platform.common.Values;
import com.reform.platform.modules.auth.service.Access;
import com.reform.platform.modules.project.domain.FileAccessCategory;
import com.reform.platform.modules.project.entity.DownloadPolicyEntity;
import com.reform.platform.modules.project.mapper.DownloadPolicyMapper;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Controls authenticated Web file bytes, including preview bytes. It is neither DRM nor a
 * restriction on the separate lease-authenticated Worker transport.
 */
@Service
public class DownloadPolicyService {
    public static final List<String> ROLES = List.of("OWNER", "EDITOR", "REVIEWER", "VIEWER");
    public static final List<String> CATEGORIES =
            java.util.Arrays.stream(FileAccessCategory.values()).map(Enum::name).toList();
    private final DownloadPolicyMapper mapper;
    private final Access access;

    public DownloadPolicyService(DownloadPolicyMapper mapper, Access access) {
        this.mapper = mapper;
        this.access = access;
    }

    public Map<String, Object> get(String project, String user) {
        // Current user validity, project membership/role, and the whole matrix are
        // read by one statement. No stale login-time role or mixed matrix revision.
        var rows = mapper.currentPolicy(user, project);
        if (rows.isEmpty()) throw Values.missing();
        var row = rows.getFirst();
        String role = row.get("policy_role").toString();
        if (!ROLES.contains(role)) throw Values.forbidden();
        var rules =
                row.get("rules_json") == null
                        ? defaults()
                        : validateRules(Values.object(row.get("rules_json")));
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("projectId", project);
        result.put("revision", row.get("revision") == null ? 0 : row.get("revision"));
        result.put("rules", rules);
        result.put("currentRole", role);
        result.put("effective", rules.get(role));
        result.put("canManage", role.equals("OWNER"));
        result.put("updatedBy", row.get("updated_by"));
        result.put(
                "updatedAt",
                row.get("updated_at") instanceof Timestamp timestamp
                        ? timestamp.toInstant().toString()
                        : null);
        return result;
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Map<String, Object> update(String project, Map<String, Object> input, String user) {
        if (!input.keySet().equals(Set.of("revision", "rules")))
            throw Values.bad("下载策略仅接受revision与完整rules矩阵");
        int expected = revision(input.get("revision"));
        var rules = validateRules(input.get("rules"));
        // IAM controls remain editable on archived projects and after OWNER denies its own file
        // bytes.
        access.lockProject(project);
        access.own(project, user);
        var rows = mapper.lockRevision(project);
        int current = rows.isEmpty() ? 0 : ((Number) rows.getFirst().get("revision")).intValue();
        if (current != expected) throw Values.conflict("下载策略已更新，请重新读取后再保存");
        if (rows.isEmpty()) {
            var policy = new DownloadPolicyEntity();
            policy.projectId = project;
            policy.revision = 1;
            policy.rulesJson = Values.encode(rules);
            policy.updatedBy = user;
            policy.updatedAt = Timestamp.from(Instant.now());
            mapper.insert(policy);
        } else
            mapper.replacePolicy(
                    current + 1,
                    Values.encode(rules),
                    user,
                    Timestamp.from(Instant.now()),
                    project);
        access.own(project, user);
        access.audit(user, "DOWNLOAD_POLICY_UPDATED", project);
        return get(project, user);
    }

    public void require(String project, String category, String user) {
        requireCategories(project, Set.of(category), user);
    }

    public List<String> readableProjects(String user, FileAccessCategory category) {
        var result = new java.util.ArrayList<String>();
        for (var row : mapper.visiblePoliciesForUser(user)) {
            var role = row.get("policy_role").toString();
            var rules =
                    row.get("rules_json") == null
                            ? defaults()
                            : validateRules(Values.object(row.get("rules_json")));
            if (Boolean.TRUE.equals(rules.getOrDefault(role, Map.of()).get(category.name())))
                result.add(row.get("id").toString());
        }
        return result;
    }

    public void requireCategories(String project, Set<String> categories, String user) {
        var snapshot = get(project, user);
        var effective = Values.object(snapshot.get("effective"));
        for (String category : categories) {
            if (!CATEGORIES.contains(category)) throw Values.forbidden();
            if (!Boolean.TRUE.equals(effective.get(category)))
                throw new org.springframework.web.server.ResponseStatusException(
                        org.springframework.http.HttpStatus.FORBIDDEN,
                        "当前角色没有" + FileAccessCategory.valueOf(category).title() + "的文件访问权限");
        }
    }

    public record FileCategory(String projectId, String category) {}

    /**
     * Only server code calls this metadata classifier. It never grants access by URL possession.
     */
    public FileCategory fileCategory(String id, String expectedAsset, String expectedVersion) {
        var rows = mapper.fileCategory(id);
        if (rows.isEmpty()) throw Values.missing();
        var row = rows.getFirst();
        if (expectedAsset != null && !expectedAsset.equals(row.get("asset_id"))
                || expectedVersion != null && !expectedVersion.equals(row.get("version_id")))
            throw Values.conflict("归档文件与保存的资产版本关系不一致");
        String category;
        if ("report".equals(row.get("file_role"))) category = FileAccessCategory.REPORT.name();
        else
            category =
                    switch (row.get("kind").toString()) {
                        case "SOURCE" -> "SOURCE";
                        case "CANONICAL" -> "WORKING";
                        case "CANDIDATE" -> "CANDIDATE";
                        default -> throw Values.forbidden();
                    };
        return new FileCategory(row.get("project_id").toString(), category);
    }

    public void requireFile(String id, String user) {
        var category = fileCategory(id, null, null);
        require(category.projectId(), category.category(), user);
    }

    public FileCategory referenceCategory(String asset, String version, String id) {
        var rows = mapper.referenceCategory(id, asset, version);
        if (rows.isEmpty()) throw Values.missing();
        return new FileCategory(
                rows.getFirst().get("project_id").toString(), FileAccessCategory.REFERENCE.name());
    }

    public void requireReference(String asset, String version, String id, String user) {
        var category = referenceCategory(asset, version, id);
        require(category.projectId(), category.category(), user);
    }

    private static Map<String, Map<String, Boolean>> defaults() {
        Map<String, Map<String, Boolean>> result = new LinkedHashMap<>();
        for (String role : ROLES) {
            Map<String, Boolean> categories = new LinkedHashMap<>();
            for (String category : CATEGORIES) categories.put(category, true);
            result.put(role, categories);
        }
        return result;
    }

    private static Map<String, Map<String, Boolean>> validateRules(Object value) {
        if (!(value instanceof Map<?, ?> raw) || !raw.keySet().equals(Set.copyOf(ROLES)))
            throw Values.bad("下载策略必须完整包含OWNER、EDITOR、REVIEWER和VIEWER四个角色");
        Map<String, Map<String, Boolean>> result = new LinkedHashMap<>();
        for (String role : ROLES) {
            if (!(raw.get(role) instanceof Map<?, ?> categories)
                    || !categories.keySet().equals(Set.copyOf(CATEGORIES)))
                throw Values.bad("每个角色必须完整提供六类文件访问策略");
            Map<String, Boolean> checked = new LinkedHashMap<>();
            for (String category : CATEGORIES) {
                if (!(categories.get(category) instanceof Boolean allowed))
                    throw Values.bad("下载策略必须为JSON布尔值，不接受字符串或数字");
                checked.put(category, allowed);
            }
            result.put(role, checked);
        }
        return result;
    }

    private static int revision(Object value) {
        if (!(value instanceof Integer
                || value instanceof Long
                || value instanceof java.math.BigInteger)) throw Values.bad("revision必须为非负JSON整数");
        try {
            int revision = new java.math.BigInteger(value.toString()).intValueExact();
            if (revision < 0 || revision == Integer.MAX_VALUE) throw new ArithmeticException();
            return revision;
        } catch (ArithmeticException error) {
            throw Values.bad("revision超出支持范围");
        }
    }
}
