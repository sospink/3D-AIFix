package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.reform.platform.modules.auth.service.BootstrapAdmin;
import com.reform.platform.modules.user.mapper.UserAccountMapper;
import org.junit.jupiter.api.Test;
import org.springframework.security.crypto.password.PasswordEncoder;

class BootstrapAdminTest {
    @Test
    void aNewAdministratorAcceptsSixDigitPassword() {
        var db = mock(UserAccountMapper.class);
        var encoder = mock(PasswordEncoder.class);
        when(db.selectCount(any())).thenReturn(0L);
        when(encoder.encode("123456")).thenReturn("encoded-six-digit");
        assertDoesNotThrow(() -> new BootstrapAdmin(db, encoder, "admin", "123456").run(null));
        verify(encoder).encode("123456");
    }

    @Test
    void anExistingAccountDoesNotRevalidateOrReplaceItsBootstrapSecret() {
        var db = mock(UserAccountMapper.class);
        var encoder = mock(PasswordEncoder.class);
        when(db.selectCount(any())).thenReturn(1L);
        assertDoesNotThrow(() -> new BootstrapAdmin(db, encoder, "admin", "short").run(null));
        verifyNoInteractions(encoder);
        verify(db, never()).insert(any(com.reform.platform.modules.user.entity.UserAccount.class));
    }

    @Test
    void aNewAdministratorStillRequiresTheBootstrapMinimum() {
        var db = mock(UserAccountMapper.class);
        var encoder = mock(PasswordEncoder.class);
        when(db.selectCount(any())).thenReturn(0L);
        assertThrows(
                IllegalStateException.class,
                () -> new BootstrapAdmin(db, encoder, "admin", "short").run(null));
        verifyNoInteractions(encoder);
        verify(db, never()).insert(any(com.reform.platform.modules.user.entity.UserAccount.class));
    }

    @Test
    void aNewAdministratorUsesTheTypedMapperAndNeverStoresTheSeedInPlaintext() {
        var db = mock(UserAccountMapper.class);
        var encoder = mock(PasswordEncoder.class);
        when(db.selectCount(any())).thenReturn(0L);
        when(encoder.encode("test-bootstrap-long-secret")).thenReturn("encoded-secret");
        new BootstrapAdmin(db, encoder, "admin", "test-bootstrap-long-secret").run(null);
        var account =
                org.mockito.ArgumentCaptor.forClass(
                        com.reform.platform.modules.user.entity.UserAccount.class);
        verify(db).insert(account.capture());
        assertEquals("admin", account.getValue().getUsername());
        assertEquals("ADMIN", account.getValue().getRoleName());
        assertEquals("encoded-secret", account.getValue().getPasswordHash());
        assertTrue(account.getValue().getEnabled());
    }
}
