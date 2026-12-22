package com.reform.platform.modules.user.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.reform.platform.common.DatabaseTimes;
import com.reform.platform.common.Values;
import com.reform.platform.modules.auth.domain.AccountRole;
import com.reform.platform.modules.auth.service.Access;
import com.reform.platform.modules.auth.service.PasswordPolicy;
import com.reform.platform.modules.user.dto.UserRequests;
import com.reform.platform.modules.user.entity.UserAccount;
import com.reform.platform.modules.user.mapper.UserAccountMapper;
import com.reform.platform.modules.user.vo.UserPage;
import com.reform.platform.modules.user.vo.UserView;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class UserService {
    private final UserAccountMapper users;
    private final Access access;
    private final PasswordEncoder encoder;
    private final PasswordPolicy passwords;
    private final DatabaseTimes times;

    public UserService(
            UserAccountMapper users,
            Access access,
            PasswordEncoder encoder,
            PasswordPolicy passwords,
            DatabaseTimes times) {
        this.users = users;
        this.access = access;
        this.encoder = encoder;
        this.passwords = passwords;
        this.times = times;
    }

    public UserPage list(
            String actor, String search, int page, int size, Boolean enabled, String role) {
        access.requireAdmin(actor);
        Values.page(page);
        Values.size(size);
        if (role != null && role.isBlank()) {
            role = null;
        }
        if (role != null && !AccountRole.names().contains(role)) {
            throw Values.bad("未知角色");
        }
        String pattern = Values.like(search);
        long total = users.countSearch(pattern, enabled, role);
        var items =
                users
                        .search(pattern, enabled, role, size, (page - 1) * size, times.isMysql())
                        .stream()
                        .map(UserView::from)
                        .toList();
        return new UserPage(items, total, page, size);
    }

    public UserView detail(String username, String actor) {
        access.requireAdmin(actor);
        return UserView.from(requireUser(username));
    }

    @Transactional
    public UserView create(UserRequests.Create input, String actor) {
        access.requireAdmin(actor);
        passwords.validate(input.password());
        var account = new UserAccount();
        account.setUsername(input.username());
        account.setDisplayName(input.displayName().trim());
        account.setPasswordHash(encoder.encode(input.password()));
        account.setRoleName(input.role());
        account.setEnabled(true);
        try {
            users.insert(account);
        } catch (DuplicateKeyException error) {
            throw Values.conflict("用户名已存在或被历史账号占用");
        }
        access.audit(actor, "USER_CREATED", input.username());
        return UserView.from(requireUser(input.username()));
    }

    @Transactional
    public UserView update(String username, UserRequests.Update input, String actor) {
        access.requireAdmin(actor);
        users.lockAdministrators();
        var existing = requireUser(username);
        if (input.displayName() == null && input.role() == null && input.enabled() == null) {
            throw Values.bad("至少提供一个修改字段");
        }
        String display =
                input.displayName() == null
                        ? UserView.from(existing).displayName()
                        : input.displayName().trim();
        if (display.isBlank()) {
            throw Values.bad("显示名不能为空");
        }
        String role = input.role() == null ? existing.getRoleName() : input.role();
        boolean enabled = input.enabled() == null ? existing.getEnabled() : input.enabled();
        protect(existing, actor, role, enabled, false);
        users.update(
                null,
                Wrappers.<UserAccount>lambdaUpdate()
                        .eq(UserAccount::getUsername, username)
                        .eq(UserAccount::getDeleted, false)
                        .set(UserAccount::getDisplayName, display)
                        .set(UserAccount::getRoleName, role)
                        .set(UserAccount::getEnabled, enabled));
        if (!role.equals(existing.getRoleName()) || enabled != existing.getEnabled()) {
            access.invalidate(username);
        }
        access.audit(actor, "USER_UPDATED", username);
        return UserView.from(requireUser(username));
    }

    @Transactional
    public void delete(String username, String actor) {
        access.requireAdmin(actor);
        users.lockAdministrators();
        var existing = requireUser(username);
        protect(existing, actor, "MEMBER", false, true);
        if (users.countOwnedProjects(username) > 0) {
            throw Values.conflict("该用户仍拥有项目，请先处理项目");
        }
        users.update(
                null,
                Wrappers.<UserAccount>lambdaUpdate()
                        .eq(UserAccount::getUsername, username)
                        .set(UserAccount::getEnabled, false)
                        .set(UserAccount::getDeleted, true));
        users.deleteMemberships(username);
        access.invalidate(username);
        access.audit(actor, "USER_DELETED", username);
    }

    @Transactional
    public void resetPassword(String username, String password, String actor) {
        access.requireAdmin(actor);
        requireUser(username);
        passwords.validate(password);
        users.update(
                null,
                Wrappers.<UserAccount>lambdaUpdate()
                        .eq(UserAccount::getUsername, username)
                        .set(UserAccount::getPasswordHash, encoder.encode(password)));
        access.invalidate(username);
        access.audit(actor, "USER_PASSWORD_RESET", username);
    }

    private UserAccount requireUser(String username) {
        var account = users.findVisible(username, times.isMysql());
        if (account == null) {
            throw Values.missing();
        }
        return account;
    }

    private void protect(
            UserAccount account, String actor, String role, boolean enabled, boolean deleting) {
        if (account.getUsername().equalsIgnoreCase(actor)
                && (deleting || !enabled || !role.equals("ADMIN"))) {
            throw Values.conflict("不能删除、停用或降级当前管理员");
        }
        if ("ADMIN".equals(account.getRoleName())
                && account.getEnabled()
                && (!enabled || !role.equals("ADMIN"))
                && users.selectCount(
                                Wrappers.<UserAccount>lambdaQuery()
                                        .eq(UserAccount::getRoleName, "ADMIN")
                                        .eq(UserAccount::getEnabled, true)
                                        .eq(UserAccount::getDeleted, false))
                        <= 1) {
            throw Values.conflict("至少保留一个启用的管理员");
        }
    }
}
