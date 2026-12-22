package com.reform.platform.modules.auth.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.reform.platform.common.Values;
import com.reform.platform.modules.auth.vo.SessionView;
import com.reform.platform.modules.user.entity.UserAccount;
import com.reform.platform.modules.user.mapper.UserAccountMapper;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AuthenticationService {
    private final UserAccountMapper users;
    private final PasswordEncoder encoder;
    private final PasswordPolicy passwords;
    private final Access access;

    public AuthenticationService(
            UserAccountMapper users,
            PasswordEncoder encoder,
            PasswordPolicy passwords,
            Access access) {
        this.users = users;
        this.encoder = encoder;
        this.passwords = passwords;
        this.access = access;
    }

    public SessionView session(String username) {
        if (username == null) {
            return SessionView.guest();
        }
        var account = activeAccount(username);
        if (account == null) {
            return SessionView.guest();
        }
        String display = account.getDisplayName().isBlank() ? username : account.getDisplayName();
        return new SessionView(true, username, display, account.getRoleName());
    }

    public UserAccount activeAccount(String username) {
        return users.selectOne(
                Wrappers.<UserAccount>lambdaQuery()
                        .eq(UserAccount::getUsername, username)
                        .eq(UserAccount::getEnabled, true)
                        .eq(UserAccount::getDeleted, false));
    }

    @Transactional
    public void changePassword(String username, String currentPassword, String newPassword) {
        passwords.validate(newPassword);
        String hash = users.lockPassword(username);
        if (!encoder.matches(currentPassword, hash)) {
            throw Values.bad("当前密码不正确");
        }
        if (encoder.matches(newPassword, hash)) {
            throw Values.bad("新密码不能与旧密码相同");
        }
        users.update(
                null,
                Wrappers.<UserAccount>lambdaUpdate()
                        .eq(UserAccount::getUsername, username)
                        .set(UserAccount::getPasswordHash, encoder.encode(newPassword)));
        access.invalidate(username);
        access.audit(username, "PASSWORD_CHANGED", username);
    }
}
