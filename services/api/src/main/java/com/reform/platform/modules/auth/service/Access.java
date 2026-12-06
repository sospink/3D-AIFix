package com.reform.platform.modules.auth.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.reform.platform.common.Values;
import com.reform.platform.modules.auth.domain.AccountRole;
import com.reform.platform.modules.project.domain.ProjectRole;
import com.reform.platform.modules.project.entity.ProjectRecord;
import com.reform.platform.modules.project.mapper.ProjectMapper;
import com.reform.platform.modules.system.service.AuditWriter;
import com.reform.platform.modules.user.entity.UserAccount;
import com.reform.platform.modules.user.mapper.UserAccountMapper;
import org.springframework.stereotype.Service;

@Service
public class Access {
    private final UserAccountMapper users;
    private final ProjectMapper projects;
    private final AuditWriter audit;

    public Access(UserAccountMapper users, ProjectMapper projects, AuditWriter audit) {
        this.users = users;
        this.projects = projects;
        this.audit = audit;
    }

    public boolean admin(String username) {
        return users.selectCount(
                        Wrappers.<UserAccount>lambdaQuery()
                                .eq(UserAccount::getUsername, username)
                                .eq(UserAccount::getEnabled, true)
                                .eq(UserAccount::getDeleted, false)
                                .eq(UserAccount::getRoleName, AccountRole.ADMIN.name()))
                > 0;
    }

    public void requireAdmin(String username) {
        if (!admin(username)) {
            throw Values.forbidden();
        }
    }

    public void lockProject(String id) {
        if (projects.lockVisible(id) == null) {
            throw Values.missing();
        }
    }

    public boolean isProjectActive(String id) {
        var project = visibleProject(id);
        return "ACTIVE".equals(project.getStatus());
    }

    /** Writers retain this project-row lock until the surrounding business transaction commits. */
    public void requireActiveProject(String id) {
        var project = projects.lockVisible(id);
        if (project == null) {
            throw Values.missing();
        }
        if (!"ACTIVE".equals(project.getStatus())) {
            throw Values.conflict("项目已归档，仅可查看和下载；请先恢复项目后再修改");
        }
    }

    public String projectRole(String projectId, String username) {
        var project = visibleProject(projectId);
        if (admin(username) || project.getOwnerUsername().equals(username)) {
            return ProjectRole.OWNER.name();
        }
        String role = projects.memberRole(projectId, username);
        if (role == null) {
            throw Values.missing();
        }
        return role;
    }

    public void view(String projectId, String user) {
        projectRole(projectId, user);
    }

    public void edit(String projectId, String user) {
        lockProject(projectId);
        if (!ProjectRole.editors().contains(projectRole(projectId, user))) {
            throw Values.forbidden();
        }
        requireActiveProject(projectId);
    }

    public void review(String projectId, String user) {
        lockProject(projectId);
        if (!ProjectRole.reviewers().contains(projectRole(projectId, user))) {
            throw Values.forbidden();
        }
        requireActiveProject(projectId);
    }

    public void own(String projectId, String user) {
        if (!projectRole(projectId, user).equals(ProjectRole.OWNER.name())) {
            throw Values.forbidden();
        }
    }

    public void audit(String user, String action, String resource) {
        audit.record(user, action, resource);
    }

    public void invalidate(String username) {
        users.deleteSessions(username);
    }

    private ProjectRecord visibleProject(String id) {
        var project =
                projects.selectOne(
                        Wrappers.<ProjectRecord>lambdaQuery()
                                .eq(ProjectRecord::getId, id)
                                .eq(ProjectRecord::getDeleted, false));
        if (project == null) {
            throw Values.missing();
        }
        return project;
    }
}
