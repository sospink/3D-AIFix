package com.reform.platform.auth;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
@Component
public class BootstrapAdmin implements ApplicationRunner {
  private final JdbcTemplate db; private final PasswordEncoder encoder;
  private final String username,password;
  public BootstrapAdmin(JdbcTemplate db,PasswordEncoder encoder,@Value("${app.admin-username}") String username,@Value("${app.admin-password}") String password) {
    this.db=db; this.encoder=encoder; this.username=username; this.password=password;
  }
  public void run(ApplicationArguments args) {
    if(password.length()<16) throw new IllegalStateException("APP_ADMIN_PASSWORD must contain at least 16 characters");
    if(db.queryForObject("SELECT COUNT(*) FROM app_users WHERE username=?",Integer.class,username)==0)
      db.update("INSERT INTO app_users(username,password_hash,role_name,enabled) VALUES(?,?,'ADMIN',true)",username,encoder.encode(password));
  }
}
