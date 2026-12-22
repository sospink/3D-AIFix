package com.reform.platform.modules.auth.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.reform.platform.modules.user.entity.UserAccount;
import com.reform.platform.modules.user.mapper.UserAccountMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

@Component
public class BootstrapAdmin implements ApplicationRunner {
    private final UserAccountMapper users;
    private final PasswordEncoder encoder;
    private final String username, password;

    public BootstrapAdmin(
            UserAccountMapper users,
            PasswordEncoder encoder,
            @Value("${app.admin-username}") String username,
            @Value("${app.admin-password}") String password) {
        this.users = users;
        this.encoder = encoder;
        this.username = username;
        this.password = password;
    }

    public void run(ApplicationArguments args) {
        if (users.selectCount(
                        Wrappers.<UserAccount>lambdaQuery().eq(UserAccount::getUsername, username))
                > 0) return;
        if (!PasswordPolicy.validLength(password))
            throw new IllegalStateException(
                    "APP_ADMIN_PASSWORD must contain at least 6 characters and at most 72 UTF-8 bytes");
        var account = new UserAccount();
        account.setUsername(username);
        account.setPasswordHash(encoder.encode(password));
        account.setRoleName("ADMIN");
        account.setEnabled(true);
        users.insert(account);
    }
}
