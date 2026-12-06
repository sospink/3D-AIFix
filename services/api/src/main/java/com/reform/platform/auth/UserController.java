package com.reform.platform.auth;

import java.nio.charset.StandardCharsets;
import java.security.Principal;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import com.reform.platform.common.Api;
import com.reform.platform.common.Values;
import com.reform.platform.common.DatabaseTimes;

@RestController @RequestMapping("/api/v1/users")
public class UserController {
  private final JdbcTemplate db;private final Access access;private final PasswordEncoder encoder;
  private final DatabaseTimes times;
  public UserController(JdbcTemplate db,Access access,PasswordEncoder encoder,DatabaseTimes times){this.db=db;this.access=access;this.encoder=encoder;this.times=times;}
  public record Create(@NotBlank @Pattern(regexp="[A-Za-z0-9_.-]{3,64}") String username,
      @NotBlank @Size(max=120) String displayName,@NotBlank String password,
      @NotBlank @Pattern(regexp="ADMIN|MEMBER") String role){}
  public record Update(@Size(min=1,max=120) String displayName,
      @Pattern(regexp="ADMIN|MEMBER") String role,Boolean enabled){}
  public record Password(@NotBlank String password){}
  public static void validatePassword(String password){
    int bytes=password.getBytes(StandardCharsets.UTF_8).length;
    if(password.length()<12||bytes>72)throw Values.bad("密码至少12位且UTF-8不超过72字节");
  }
  @GetMapping public Object list(Principal user,@RequestParam(defaultValue="") String q,
      @RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int size,
      @RequestParam(required=false) Boolean enabled,@RequestParam(required=false) String role){
    access.requireAdmin(user.getName());Values.page(page);Values.size(size);
    String where="deleted=false AND (username LIKE ? ESCAPE '!' OR display_name LIKE ? ESCAPE '!')";
    List<Object> args=new ArrayList<>(List.of(Values.like(q),Values.like(q)));
    if(enabled!=null){where+=" AND enabled=?";args.add(enabled);}
    if(role!=null&&!role.isBlank()){if(!List.of("ADMIN","MEMBER").contains(role))throw Values.bad("未知角色");where+=" AND role_name=?";args.add(role);}
    Long total=db.queryForObject("SELECT COUNT(*) FROM app_users WHERE "+where,Long.class,args.toArray());
    args.add(size);args.add((page-1)*size);
    var rows=db.queryForList("SELECT username,display_name,role_name AS role,enabled,created_at,"+times.epochColumn("created_at")+" FROM app_users WHERE "+where+" ORDER BY created_at,username LIMIT ? OFFSET ?",args.toArray());
    var items=Values.camelList(rows);items.forEach(this::displayNameFallback);
    return Api.data(Values.page(items,total,page,size));
  }
  @GetMapping("/{username}") public Object detail(@PathVariable String username,Principal user){access.requireAdmin(user.getName());return Api.data(get(username));}
  @PostMapping @ResponseStatus(HttpStatus.CREATED) @Transactional
  public Object create(@Valid @RequestBody Create input,Principal user){
    access.requireAdmin(user.getName());validatePassword(input.password());
    try{db.update("INSERT INTO app_users(username,display_name,password_hash,role_name,enabled) VALUES(?,?,?,?,true)",input.username(),input.displayName().trim(),encoder.encode(input.password()),input.role());}
    catch(DuplicateKeyException error){throw Values.conflict("用户名已存在或被历史账号占用");}
    access.audit(user.getName(),"USER_CREATED",input.username());return Api.data(get(input.username()));
  }
  @PatchMapping("/{username}") @Transactional
  public Object update(@PathVariable String username,@Valid @RequestBody Update input,Principal user){
    access.requireAdmin(user.getName());lockAdmins();var existing=get(username);
    if(input.displayName()==null&&input.role()==null&&input.enabled()==null)throw Values.bad("至少提供一个修改字段");
    String display=input.displayName()==null?existing.get("displayName").toString():input.displayName().trim();
    if(display.isBlank())throw Values.bad("显示名不能为空");
    String role=input.role()==null?existing.get("role").toString():input.role();
    boolean enabled=input.enabled()==null?(Boolean)existing.get("enabled"):input.enabled();
    protect(username,user.getName(),role,enabled,false);
    db.update("UPDATE app_users SET display_name=?,role_name=?,enabled=? WHERE username=? AND deleted=false",display,role,enabled,username);
    if(!role.equals(existing.get("role"))||enabled!=(Boolean)existing.get("enabled"))access.invalidate(username);
    access.audit(user.getName(),"USER_UPDATED",username);return Api.data(get(username));
  }
  @DeleteMapping("/{username}") @ResponseStatus(HttpStatus.NO_CONTENT) @Transactional
  public void delete(@PathVariable String username,Principal user){
    access.requireAdmin(user.getName());lockAdmins();get(username);
    protect(username,user.getName(),"MEMBER",false,true);
    if(db.queryForObject("SELECT COUNT(*) FROM projects WHERE owner_username=? AND deleted=false",Integer.class,username)>0)throw Values.conflict("该用户仍拥有项目，请先处理项目");
    db.update("UPDATE app_users SET enabled=false,deleted=true WHERE username=?",username);
    db.update("DELETE FROM project_members WHERE username=?",username);
    access.invalidate(username);access.audit(user.getName(),"USER_DELETED",username);
  }
  @PostMapping("/{username}/reset-password") @ResponseStatus(HttpStatus.NO_CONTENT) @Transactional
  public void reset(@PathVariable String username,@Valid @RequestBody Password input,Principal user){
    access.requireAdmin(user.getName());get(username);validatePassword(input.password());
    db.update("UPDATE app_users SET password_hash=? WHERE username=?",encoder.encode(input.password()),username);
    access.invalidate(username);access.audit(user.getName(),"USER_PASSWORD_RESET",username);
  }
  private Map<String,Object> get(String username){
    var rows=db.queryForList("SELECT username,display_name,role_name AS role,enabled,created_at,"+times.epochColumn("created_at")+" FROM app_users WHERE username=? AND deleted=false",username);
    if(rows.isEmpty())throw Values.missing();var result=Values.camel(rows.getFirst());displayNameFallback(result);return result;
  }
  private void displayNameFallback(Map<String,Object> result){if(result.get("displayName").toString().isBlank())result.put("displayName",result.get("username"));DatabaseTimes.normalizeCreatedAt(result);}
  private void lockAdmins(){db.queryForList("SELECT username FROM app_users WHERE role_name='ADMIN' AND enabled=true AND deleted=false FOR UPDATE");}
  private void protect(String username,String actor,String role,boolean enabled,boolean deleting){
    var existing=get(username);
    if(existing.get("username").toString().equalsIgnoreCase(actor)&&(deleting||!enabled||!role.equals("ADMIN")))throw Values.conflict("不能删除、停用或降级当前管理员");
    if(existing.get("role").equals("ADMIN")&&(Boolean)existing.get("enabled")&&(!enabled||!role.equals("ADMIN"))&&
        db.queryForObject("SELECT COUNT(*) FROM app_users WHERE role_name='ADMIN' AND enabled=true AND deleted=false",Integer.class)<=1)throw Values.conflict("至少保留一个启用的管理员");
  }
}
