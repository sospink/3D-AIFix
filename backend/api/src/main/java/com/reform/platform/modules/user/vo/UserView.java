package com.reform.platform.modules.user.vo;

import com.reform.platform.common.DatabaseTimes;
import com.reform.platform.modules.user.entity.UserAccount;
import java.time.Instant;

/** Public user projection deliberately excludes authentication and deletion fields. */
public record UserView(
        String username, String displayName, String role, Boolean enabled, Instant createdAt) {
    public static UserView from(UserAccount account) {
        Instant created =
                account.getCreatedAtEpoch() != null
                        ? DatabaseTimes.fromEpoch(account.getCreatedAtEpoch())
                        : account.getCreatedAt().toInstant();
        String display =
                account.getDisplayName().isBlank()
                        ? account.getUsername()
                        : account.getDisplayName();
        return new UserView(
                account.getUsername(),
                display,
                account.getRoleName(),
                account.getEnabled(),
                created);
    }
}
