package com.reform.platform.auth;
import java.security.Principal;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.security.web.csrf.CsrfToken;
import com.reform.platform.common.Api;
import com.reform.platform.common.Values;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.http.HttpStatus;
@RestController @RequestMapping("/api/v1/auth")
public class AuthController {
  private final JdbcTemplate db;private final PasswordEncoder encoder;private final Access access;
  private final TransactionTemplate transactions;
  public AuthController(JdbcTemplate db,PasswordEncoder encoder,Access access,PlatformTransactionManager manager){this.db=db;this.encoder=encoder;this.access=access;this.transactions=new TransactionTemplate(manager);}
  @GetMapping("/csrf") public Object csrf(CsrfToken token) {
    return Api.data(Map.of("headerName",token.getHeaderName(),"token",token.getToken()));
  }
  @GetMapping("/session") public Object session(Principal user) {
    if(user==null)return Api.data(Map.of("authenticated",false,"username","","displayName","","role",""));
    var rows=db.queryForList("SELECT display_name,role_name FROM app_users WHERE username=? AND enabled=true AND deleted=false",user.getName());
    if(rows.isEmpty())return Api.data(Map.of("authenticated",false,"username","","displayName","","role",""));
    var row=rows.getFirst();
    return Api.data(Map.of("authenticated",true,"username",user.getName(),"displayName",row.get("display_name").toString().isBlank()?user.getName():row.get("display_name"),"role",row.get("role_name")));
  }
  public record Password(@NotBlank String currentPassword,@NotBlank String newPassword){}
  @PostMapping("/password") @ResponseStatus(HttpStatus.NO_CONTENT)
  public void password(@Valid @RequestBody Password input,Principal user,jakarta.servlet.http.HttpServletRequest request){
    UserController.validatePassword(input.newPassword());
    transactions.executeWithoutResult(status->{
      String hash=db.queryForObject("SELECT password_hash FROM app_users WHERE username=? AND enabled=true AND deleted=false FOR UPDATE",String.class,user.getName());
      if(!encoder.matches(input.currentPassword(),hash))throw Values.bad("当前密码不正确");
      if(encoder.matches(input.newPassword(),hash))throw Values.bad("新密码不能与旧密码相同");
      db.update("UPDATE app_users SET password_hash=? WHERE username=?",encoder.encode(input.newPassword()),user.getName());
      access.invalidate(user.getName());access.audit(user.getName(),"PASSWORD_CHANGED",user.getName());
    });
    // Spring Session deletes through its own transaction. Do not hold its row locks here.
    var session=request.getSession(false);if(session!=null)session.invalidate();
    org.springframework.security.core.context.SecurityContextHolder.clearContext();
  }
}
