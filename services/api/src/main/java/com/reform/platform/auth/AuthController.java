package com.reform.platform.auth;
import java.security.Principal;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.security.web.csrf.CsrfToken;
import com.reform.platform.common.Api;
@RestController @RequestMapping("/api/v1/auth")
public class AuthController {
  @GetMapping("/csrf") public Object csrf(CsrfToken token) {
    return Api.data(Map.of("headerName",token.getHeaderName(),"token",token.getToken()));
  }
  @GetMapping("/session") public Object session(Principal user) {
    return Api.data(Map.of("authenticated",user!=null,"username",user==null?"":user.getName()));
  }
}
