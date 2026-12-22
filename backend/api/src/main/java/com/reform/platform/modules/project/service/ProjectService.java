package com.reform.platform.modules.project.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.reform.platform.common.Values;
import com.reform.platform.modules.auth.service.Access;
import com.reform.platform.modules.auth.service.AuthenticationService;
import com.reform.platform.modules.project.dto.ProjectRequests;
import com.reform.platform.modules.project.entity.ProjectMember;
import com.reform.platform.modules.project.entity.ProjectRecord;
import com.reform.platform.modules.project.mapper.ProjectMapper;
import com.reform.platform.modules.project.vo.MemberView;
import com.reform.platform.modules.project.vo.ProjectView;
import com.reform.platform.modules.user.mapper.UserAccountMapper;
import java.math.BigInteger;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ProjectService {
    private final ProjectMapper projects;
    private final UserAccountMapper users;
    private final AuthenticationService authentication;
    private final Access access;

    public ProjectService(
            ProjectMapper projects,
            UserAccountMapper users,
            AuthenticationService authentication,
            Access access) {
        this.projects = projects;
        this.users = users;
        this.authentication = authentication;
        this.access = access;
    }

    public List<ProjectView> list(String user, String search, String status) {
        if (!Set.of("ACTIVE", "ARCHIVED", "ALL").contains(status)) {
            throw Values.bad("项目状态仅支持ACTIVE、ARCHIVED或ALL");
        }
        return projects
                .searchVisible(access.admin(user), user, Values.like(search), status)
                .stream()
                .map(project -> decorate(project, user))
                .toList();
    }

    public record ProjectPage(List<ProjectView> items, long total, int page, int size) {}

    public ProjectPage page(String user, String search, String status, int page, int size) {
        Values.page(page);
        Values.size(size);
        if (!Set.of("ACTIVE", "ARCHIVED", "ALL").contains(status)) throw Values.bad("未知项目状态");
        boolean admin = access.admin(user);
        String pattern = Values.like(search);
        var rows = projects.searchPage(admin, user, pattern, status, size, (page - 1) * size);
        var items = rows.stream().map(project -> decorate(project, user)).toList();
        return new ProjectPage(
                items, projects.countVisible(admin, user, pattern, status), page, size);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public ProjectView create(ProjectRequests.Create input, String user) {
        if (users.lockEnabledUser(user) == null) {
            throw Values.forbidden();
        }
        var project = new ProjectRecord();
        project.setId(UUID.randomUUID().toString());
        project.setOwnerUsername(user);
        project.setName(input.name().trim());
        project.setDescription(input.description() == null ? "" : input.description());
        project.setCreatedAt(Timestamp.from(Instant.now()));
        projects.insert(project);
        access.audit(user, "PROJECT_CREATED", project.getId());
        return get(project.getId(), user);
    }

    public ProjectView get(String id, String user) {
        access.view(id, user);
        var project =
                projects.selectOne(
                        Wrappers.<ProjectRecord>lambdaQuery()
                                .eq(ProjectRecord::getId, id)
                                .eq(ProjectRecord::getDeleted, false));
        if (project == null) {
            throw Values.missing();
        }
        return decorate(project, user);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public ProjectView update(String id, ProjectRequests.Update input, String user) {
        access.lockProject(id);
        access.own(id, user);
        access.requireActiveProject(id);
        var existing = get(id, user);
        if (input.name() == null && input.description() == null) {
            throw Values.bad("至少提供一个修改字段");
        }
        String name = input.name() == null ? existing.name() : input.name().trim();
        if (name.isBlank()) {
            throw Values.bad("项目名称不能为空");
        }
        projects.updateDetails(
                id,
                name,
                input.description() == null ? existing.description() : input.description());
        access.audit(user, "PROJECT_UPDATED", id);
        return get(id, user);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void delete(String id, String user) {
        access.lockProject(id);
        access.own(id, user);
        access.requireActiveProject(id);
        if (hasActiveTasks(id)) {
            throw Values.conflict("项目仍有排队、运行或取消中的任务，不能删除");
        }
        if (projects.activeUploadCount(id, Timestamp.from(Instant.now())) > 0) {
            throw Values.conflict("项目仍有未完成上传，请先继续或取消上传");
        }
        if (projects.assetCount(id) > 0) {
            throw Values.conflict("项目仍有资产，不能删除");
        }
        if (projects.templateCount(id) > 0 || projects.templateHistoryCount(id) > 0) {
            throw Values.conflict("项目仍有方案模板或模板历史，请使用项目归档保留来源记录");
        }
        projects.update(
                null,
                Wrappers.<ProjectRecord>lambdaUpdate()
                        .eq(ProjectRecord::getId, id)
                        .set(ProjectRecord::getDeleted, true));
        access.audit(user, "PROJECT_DELETED", id);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public ProjectView archive(String id, ProjectRequests.Archive input, String user) {
        int expected = revision(input.revision());
        access.lockProject(id);
        access.own(id, user);
        var project = projects.selectById(id);
        requireRevision(project, expected);
        if (!"ACTIVE".equals(project.getStatus())) {
            throw Values.conflict("项目已归档，请刷新查看当前状态");
        }
        if (hasActiveTasks(id)) {
            throw Values.conflict("项目仍有排队、运行或取消中的任务，任务结束后才能归档");
        }
        projects.archive(
                id,
                user,
                Timestamp.from(Instant.now()),
                input.reason() == null ? "" : input.reason().trim());
        access.audit(user, "PROJECT_ARCHIVED", id);
        return get(id, user);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public ProjectView restore(String id, ProjectRequests.Restore input, String user) {
        int expected = revision(input.revision());
        access.lockProject(id);
        access.own(id, user);
        var project = projects.selectById(id);
        requireRevision(project, expected);
        if (!"ARCHIVED".equals(project.getStatus())) {
            throw Values.conflict("项目处于进行中，无需恢复");
        }
        projects.restore(id);
        access.audit(user, "PROJECT_RESTORED", id);
        return get(id, user);
    }

    public List<MemberView> members(String id, String user) {
        access.view(id, user);
        return projects.members(id);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public List<MemberView> setMember(String id, String username, String role, String user) {
        access.lockProject(id);
        access.own(id, user);
        if (users.lockVisibleUser(username) == null) throw Values.missing();
        if (projects.countOwnedProject(id, username) > 0) {
            throw Values.conflict("项目所有者不能降级；首期不支持所有权转移");
        }
        if (authentication.activeAccount(username) == null) {
            throw Values.bad("只能添加启用的已有用户");
        }
        if (projects.changeMember(id, username, role) == 0) {
            projects.addMember(new ProjectMember(id, username, role));
        }
        access.audit(user, "PROJECT_MEMBER_CHANGED", id);
        return members(id, user);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void removeMember(String id, String username, String user) {
        access.lockProject(id);
        access.own(id, user);
        if (users.lockVisibleUser(username) == null) throw Values.missing();
        if (projects.countOwnedProject(id, username) > 0) {
            throw Values.conflict("不能移除项目所有者");
        }
        if (projects.removeMember(id, username) != 1) {
            throw Values.missing();
        }
        access.audit(user, "PROJECT_MEMBER_REMOVED", id);
    }

    private ProjectView decorate(ProjectRecord project, String user) {
        return ProjectView.from(project, access.projectRole(project.getId(), user));
    }

    private boolean hasActiveTasks(String id) {
        if (projects.activeTaskCount(id) > 0) {
            return true;
        }
        // Legacy summary jobs stored projectId in JSON before the relational project column
        // existed.
        return projects.legacyActivePayloads().stream()
                .anyMatch(payload -> id.equals(Values.object(payload).get("projectId")));
    }

    private static void requireRevision(ProjectRecord project, int expected) {
        if (project.getRevision() != expected) {
            throw Values.conflict("项目状态或资料已更新，请刷新后再操作");
        }
    }

    private static int revision(Object value) {
        if (!(value instanceof Integer || value instanceof Long || value instanceof BigInteger)) {
            throw Values.bad("revision必须为非负JSON整数");
        }
        try {
            int revision = new BigInteger(value.toString()).intValueExact();
            if (revision < 0 || revision == Integer.MAX_VALUE) {
                throw new ArithmeticException();
            }
            return revision;
        } catch (ArithmeticException error) {
            throw Values.bad("revision超出支持范围");
        }
    }
}
