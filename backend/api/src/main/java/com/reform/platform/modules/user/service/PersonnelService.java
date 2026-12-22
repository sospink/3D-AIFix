package com.reform.platform.modules.user.service;

import com.reform.platform.common.Values;
import com.reform.platform.modules.auth.service.Access;
import com.reform.platform.modules.project.service.ProjectService;
import com.reform.platform.modules.user.dto.PersonnelRequests;
import com.reform.platform.modules.user.dto.UserRequests;
import com.reform.platform.modules.user.mapper.PersonnelMapper;
import com.reform.platform.modules.user.mapper.UserAccountMapper;
import com.reform.platform.modules.user.vo.PersonnelView;
import com.reform.platform.modules.user.vo.UserView;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/** Aggregates existing account and project services; no duplicate account write path. */
@Service
public class PersonnelService {
    private final PersonnelMapper mapper;
    private final UserAccountMapper accounts;
    private final UserService users;
    private final ProjectService membership;
    private final Access access;

    public PersonnelService(
            PersonnelMapper mapper,
            UserAccountMapper accounts,
            UserService users,
            ProjectService membership,
            Access access) {
        this.mapper = mapper;
        this.accounts = accounts;
        this.users = users;
        this.membership = membership;
        this.access = access;
    }

    public PersonnelView.Page list(
            String actor,
            String search,
            String project,
            String role,
            Boolean enabled,
            int page,
            int size) {
        Values.page(page);
        Values.size(size);
        project = blank(project);
        role = blank(role);
        boolean admin = access.admin(actor);
        if (!admin && project == null) throw Values.forbidden();
        if (project != null) access.view(project, actor);
        if (role != null
                && !Set.of("ADMIN", "OWNER", "EDITOR", "REVIEWER", "VIEWER").contains(role))
            throw Values.bad("未知人员角色");
        if (!admin && "ADMIN".equals(role)) throw Values.forbidden();
        String pattern = Values.like(search);
        var rows = mapper.search(pattern, project, role, enabled, (page - 1) * size, size);
        var grants =
                rows.isEmpty()
                        ? List.<PersonnelMapper.GrantSummary>of()
                        : mapper.grantSummaries(
                                rows.stream().map(row -> row.getUsername()).toList(),
                                admin ? null : project);
        var items = new ArrayList<PersonnelView>();
        for (var row : rows) {
            var bindings =
                    grants.stream()
                            .filter(grant -> grant.username().equalsIgnoreCase(row.getUsername()))
                            .map(
                                    grant ->
                                            new PersonnelView.Assignment(
                                                    grant.projectId(),
                                                    grant.projectName(),
                                                    grant.role()))
                            .toList();
            items.add(
                    new PersonnelView(
                            row.getUsername(),
                            row.getDisplayName(),
                            admin ? row.getRoleName() : null,
                            row.getEnabled(),
                            bindings,
                            grants.stream()
                                    .filter(
                                            grant ->
                                                    grant.username()
                                                            .equalsIgnoreCase(row.getUsername()))
                                    .mapToLong(PersonnelMapper.GrantSummary::total)
                                    .findFirst()
                                    .orElse(0)));
        }
        return new PersonnelView.Page(
                items, mapper.count(pattern, project, role, enabled), page, size);
    }

    public record GrantPage(
            List<PersonnelMapper.GrantOption> items, long total, int page, int size) {}

    public GrantPage grantPage(
            String username, String actor, String q, boolean assigned, int page, int size) {
        access.requireAdmin(actor);
        users.detail(username, actor);
        Values.page(page);
        Values.size(size);
        String pattern = Values.like(q);
        return new GrantPage(
                mapper.grantOptions(username, pattern, assigned, (page - 1) * size, size),
                mapper.grantOptionCount(username, pattern, assigned),
                page,
                size);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void updateGrantPages(String username, PersonnelRequests.Changes request, String actor) {
        access.requireAdmin(actor);
        var byProject = new java.util.TreeMap<String, PersonnelRequests.Grants>();
        for (var change : request.changes()) {
            if (change.projectId() == null
                    || change.projectId().isBlank()
                    || byProject.put(change.projectId(), change) != null)
                throw Values.bad("项目授权变更应按项目唯一提交");
        }
        lockProjects(byProject.keySet(), actor);
        for (var change : byProject.values()) updateGrants(username, change, actor);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public UserView create(PersonnelRequests.Create input, String actor) {
        access.requireAdmin(actor);
        var desired = assignments(input.assignments());
        if (desired.containsValue("OWNER")) throw Values.bad("创建账号不能指定项目所有者");
        lockProjects(desired.keySet(), actor);
        users.create(
                new UserRequests.Create(
                        input.username(), input.displayName(), input.password(), input.role()),
                actor);
        for (var grant : desired.entrySet())
            membership.setMember(grant.getKey(), input.username(), grant.getValue(), actor);
        if (!input.enabled())
            users.update(input.username(), new UserRequests.Update(null, null, false), actor);
        return users.detail(input.username(), actor);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void updateGrants(String username, PersonnelRequests.Grants input, String actor) {
        String scope = blank(input.projectId());
        if (!access.admin(actor) && scope == null) throw Values.forbidden();
        if (scope != null) access.own(scope, actor);
        var base = assignments(input.base());
        var desired = assignments(input.assignments());
        if (scope != null
                && java.util.stream.Stream.concat(base.keySet().stream(), desired.keySet().stream())
                        .anyMatch(id -> !id.equals(scope))) throw Values.forbidden();
        var ids = new TreeSet<>(base.keySet());
        ids.addAll(desired.keySet());
        if (scope != null) ids.add(scope);
        lockProjects(ids, actor);
        // Same target account serializes competing whole-list updates, including empty grants.
        if (accounts.lockVisibleUser(username) == null) throw Values.missing();
        var current = new LinkedHashMap<String, String>();
        for (var grant : mapper.grants(List.of(username), scope))
            current.put(grant.projectId(), grant.role());
        if (!current.equals(base)) throw Values.conflict("项目授权已变化，请重新读取后再保存");
        for (var grant : current.entrySet())
            if ("OWNER".equals(grant.getValue()) && !"OWNER".equals(desired.get(grant.getKey())))
                throw Values.conflict("项目所有者不能移除或降级");
        for (var grant : desired.entrySet())
            if ("OWNER".equals(grant.getValue()) && !"OWNER".equals(current.get(grant.getKey())))
                throw Values.bad("不能通过成员授权转移项目所有权");
        for (var grant : current.entrySet())
            if (!desired.containsKey(grant.getKey()))
                membership.removeMember(grant.getKey(), username, actor);
        for (var grant : desired.entrySet())
            if (!grant.getValue().equals(current.get(grant.getKey())))
                membership.setMember(grant.getKey(), username, grant.getValue(), actor);
    }

    private void lockProjects(Set<String> ids, String actor) {
        for (String id : new TreeSet<>(ids)) {
            access.lockProject(id);
            access.own(id, actor);
        }
    }

    private static Map<String, String> assignments(List<PersonnelRequests.Assignment> input) {
        var result = new LinkedHashMap<String, String>();
        for (var grant : input) {
            if (result.putIfAbsent(grant.projectId(), grant.role()) != null)
                throw Values.bad("项目不能重复授权");
        }
        return result;
    }

    private static String blank(String value) {
        return value == null || value.isBlank() ? null : value;
    }
}
