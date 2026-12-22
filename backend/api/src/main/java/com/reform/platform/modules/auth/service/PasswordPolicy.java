package com.reform.platform.modules.auth.service;

import com.reform.platform.common.Values;
import java.nio.charset.StandardCharsets;
import org.springframework.stereotype.Component;

@Component
public class PasswordPolicy {
    public static boolean validLength(String password) {
        return password != null
                && password.length() >= 6
                && password.getBytes(StandardCharsets.UTF_8).length <= 72;
    }

    public void validate(String password) {
        if (!validLength(password)) {
            throw Values.bad("密码至少6位，可使用纯数字，UTF-8不超过72字节");
        }
    }
}
