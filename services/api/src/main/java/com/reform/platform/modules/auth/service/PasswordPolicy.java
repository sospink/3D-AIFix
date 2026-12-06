package com.reform.platform.modules.auth.service;

import com.reform.platform.common.Values;
import java.nio.charset.StandardCharsets;
import org.springframework.stereotype.Component;

@Component
public class PasswordPolicy {
    public void validate(String password) {
        int bytes = password.getBytes(StandardCharsets.UTF_8).length;
        if (password.length() < 12 || bytes > 72) {
            throw Values.bad("密码至少12位且UTF-8不超过72字节");
        }
    }
}
