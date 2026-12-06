package com.reform.platform.modules.auth.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.reform.platform.modules.user.entity.UserAccount;
import com.reform.platform.modules.user.mapper.UserAccountMapper;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.stereotype.Service;

@Service
public class PlatformUserDetailsService implements UserDetailsService {
    private final UserAccountMapper users;

    public PlatformUserDetailsService(UserAccountMapper users) {
        this.users = users;
    }

    @Override
    public UserDetails loadUserByUsername(String username) {
        var account =
                users.selectOne(
                        Wrappers.<UserAccount>lambdaQuery()
                                .eq(UserAccount::getUsername, username)
                                .eq(UserAccount::getDeleted, false));
        if (account == null) {
            throw new UsernameNotFoundException("Account unavailable");
        }
        return User.withUsername(account.getUsername())
                .password(account.getPasswordHash())
                .disabled(!account.getEnabled())
                .roles(account.getRoleName())
                .build();
    }
}
