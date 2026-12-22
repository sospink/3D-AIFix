package com.reform.platform.modules.auth.domain;

import java.util.Arrays;
import java.util.Set;
import java.util.stream.Collectors;

public enum AccountRole {
    ADMIN,
    MEMBER;

    public static Set<String> names() {
        return Arrays.stream(values()).map(Enum::name).collect(Collectors.toUnmodifiableSet());
    }
}
