package com.reform.platform;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;

import com.reform.platform.modules.auth.service.PasswordPolicy;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

class PasswordPolicyTest {
    private final PasswordPolicy policy = new PasswordPolicy();

    @Test
    void sixCharactersAreEnoughWithoutCompositionRequirements() {
        for (String password : new String[] {"123456", "abcdef", "!!!!!!", "123456789", "中文密码六位"})
            assertDoesNotThrow(() -> policy.validate(password));
        assertThrows(ResponseStatusException.class, () -> policy.validate("12345"));
        assertThrows(ResponseStatusException.class, () -> policy.validate(null));
    }

    @Test
    void bcryptByteLimitIsPreserved() {
        assertDoesNotThrow(() -> policy.validate("a".repeat(72)));
        assertDoesNotThrow(() -> policy.validate("密".repeat(24)));
        assertThrows(ResponseStatusException.class, () -> policy.validate("a".repeat(73)));
        assertThrows(ResponseStatusException.class, () -> policy.validate("密".repeat(25)));
    }
}
