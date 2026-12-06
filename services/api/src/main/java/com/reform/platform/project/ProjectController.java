package com.reform.platform.project;

import java.security.Principal;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.web.bind.annotation.*;
import com.reform.platform.auth.Access;
import com.reform.platform.common.Api;
import com.reform.platform.common.Values;

@RestController @RequestMapping("/api/v1/projects")
public class ProjectController {
  private final JdbcTemplate db;private final Access access;
  public ProjectController(JdbcTemplate db,Access access){this.db=db;this.access=access;}
  public record Create(@NotBlank @Size(max=120) String name,@Size(max=2000) String description){}
  public record Update(@Size(min=1,max=120) String name,@Size(max=2000) String description){}
  public record Member(@NotBlank @Pattern(regexp="EDITOR|REVIEWER|VIEWER") String role){}
  public record Archive(@NotNull Object revision,@Size(max=500) String reason){}
  public record Restore(@NotNull Object revision){}
  @GetMapping public Object list(Principal user,@RequestParam(defaultValue="") String q,@RequestParam(defaultValue="ALL") String status){
    if(!java.util.Set.of("ACTIVE","ARCHIVED","ALL").contains(status))throw Values.bad("项目状态仅支持ACTIVE、ARCHIVED或ALL");
    var rows=db.queryForList("SELECT p.* FROM projects p WHERE p.deleted=false AND (?=true OR p.owner_username=? OR EXISTS(SELECT 1 FROM project_members m WHERE m.project_id=p.id AND m.username=?)) AND p.name LIKE ? ESCAPE '!' AND (?='ALL' OR p.status=?) ORDER BY p.created_at DESC",access.admin(user.getName()),user.getName(),user.getName(),Values.like(q),status,status);
    return Api.data(rows.stream().map(row->decorate(row,user.getName())).toList());
  }
  @PostMapping @ResponseStatus(HttpStatus.CREATED) @Transactional(isolation=Isolation.READ_COMMITTED)
  public Object create(@Valid @RequestBody Create input,Principal user){
    if(db.queryForList("SELECT username FROM app_users WHERE username=? AND enabled=true AND deleted=false FOR UPDATE",user.getName()).isEmpty())throw Values.forbidden();
    String id=UUID.randomUUID().toString();
    db.update("INSERT INTO projects(id,owner_username,name,description,created_at) VALUES(?,?,?,?,?)",id,user.getName(),input.name().trim(),input.description()==null?"":input.description(),Timestamp.from(Instant.now()));
    access.audit(user.getName(),"PROJECT_CREATED",id);return Api.data(get(id,user.getName()));
  }
  @GetMapping("/{id}") public Object getOne(@PathVariable String id,Principal user){return Api.data(get(id,user.getName()));}
  @PatchMapping("/{id}") @Transactional(isolation=Isolation.READ_COMMITTED) public Object update(@PathVariable String id,@Valid @RequestBody Update input,Principal user){
    access.lockProject(id);access.own(id,user.getName());access.requireActiveProject(id);var existing=get(id,user.getName());
    if(input.name()==null&&input.description()==null)throw Values.bad("至少提供一个修改字段");
    String name=input.name()==null?existing.get("name").toString():input.name().trim();
    if(name.isBlank())throw Values.bad("项目名称不能为空");
    db.update("UPDATE projects SET name=?,description=?,revision=revision+1 WHERE id=?",name,input.description()==null?existing.get("description"):input.description(),id);
    access.audit(user.getName(),"PROJECT_UPDATED",id);return Api.data(get(id,user.getName()));
  }
  @DeleteMapping("/{id}") @ResponseStatus(HttpStatus.NO_CONTENT) @Transactional(isolation=Isolation.READ_COMMITTED) public void delete(@PathVariable String id,Principal user){
    access.lockProject(id);access.own(id,user.getName());access.requireActiveProject(id);
    if(hasActiveTasks(id))throw Values.conflict("项目仍有排队、运行或取消中的任务，不能删除");
    if(db.queryForObject("SELECT COUNT(*) FROM upload_sessions WHERE project_id=? AND status='OPEN' AND expires_at>?",Integer.class,id,Timestamp.from(Instant.now()))>0)
      throw Values.conflict("项目仍有未完成上传，请先继续或取消上传");
    if(db.queryForObject("SELECT COUNT(*) FROM assets WHERE project_id=? AND deleted=false",Integer.class,id)>0)throw Values.conflict("项目仍有资产，不能删除");
    if(db.queryForObject("SELECT COUNT(*) FROM repair_templates WHERE project_id=?",Integer.class,id)>0||
        db.queryForObject("SELECT COUNT(*) FROM repair_template_revisions WHERE project_id=?",Integer.class,id)>0)
      throw Values.conflict("项目仍有方案模板或模板历史，请使用项目归档保留来源记录");
    db.update("UPDATE projects SET deleted=true WHERE id=?",id);access.audit(user.getName(),"PROJECT_DELETED",id);
  }
  @PostMapping("/{id}/archive") @Transactional(isolation=Isolation.READ_COMMITTED)
  public Object archive(@PathVariable String id,@Valid @RequestBody Archive input,Principal user){
    int expected=revision(input.revision());access.lockProject(id);access.own(id,user.getName());
    var project=db.queryForMap("SELECT status,revision FROM projects WHERE id=?",id);
    if(((Number)project.get("revision")).intValue()!=expected)throw Values.conflict("项目状态或资料已更新，请刷新后再操作");
    if(!"ACTIVE".equals(project.get("status")))throw Values.conflict("项目已归档，请刷新查看当前状态");
    if(hasActiveTasks(id))throw Values.conflict("项目仍有排队、运行或取消中的任务，任务结束后才能归档");
    String reason=input.reason()==null?"":input.reason().trim();
    db.update("UPDATE projects SET status='ARCHIVED',revision=revision+1,archived_by=?,archived_at=?,archive_reason=? WHERE id=?",user.getName(),Timestamp.from(Instant.now()),reason,id);
    access.audit(user.getName(),"PROJECT_ARCHIVED",id);return Api.data(get(id,user.getName()));
  }
  @PostMapping("/{id}/restore") @Transactional(isolation=Isolation.READ_COMMITTED)
  public Object restore(@PathVariable String id,@Valid @RequestBody Restore input,Principal user){
    int expected=revision(input.revision());access.lockProject(id);access.own(id,user.getName());
    var project=db.queryForMap("SELECT status,revision FROM projects WHERE id=?",id);
    if(((Number)project.get("revision")).intValue()!=expected)throw Values.conflict("项目状态或资料已更新，请刷新后再操作");
    if(!"ARCHIVED".equals(project.get("status")))throw Values.conflict("项目处于进行中，无需恢复");
    db.update("UPDATE projects SET status='ACTIVE',revision=revision+1,archived_by=NULL,archived_at=NULL,archive_reason=NULL WHERE id=?",id);
    access.audit(user.getName(),"PROJECT_RESTORED",id);return Api.data(get(id,user.getName()));
  }
  @GetMapping("/{id}/members") public Object members(@PathVariable String id,Principal user){
    access.view(id,user.getName());
    var rows=db.queryForList("SELECT u.username,u.display_name,'OWNER' AS role FROM app_users u JOIN projects p ON p.owner_username=u.username WHERE p.id=? UNION ALL SELECT u.username,u.display_name,m.member_role AS role FROM app_users u JOIN project_members m ON m.username=u.username WHERE m.project_id=? AND u.deleted=false",id,id);
    return Api.data(Values.camelList(rows));
  }
  @PutMapping("/{id}/members/{username}") @Transactional(isolation=Isolation.READ_COMMITTED) public Object member(@PathVariable String id,@PathVariable String username,@Valid @RequestBody Member input,Principal user){
    access.lockProject(id);access.own(id,user.getName());
    if(db.queryForObject("SELECT COUNT(*) FROM projects WHERE id=? AND owner_username=?",Integer.class,id,username)>0)throw Values.conflict("项目所有者不能降级；首期不支持所有权转移");
    if(db.queryForObject("SELECT COUNT(*) FROM app_users WHERE username=? AND enabled=true AND deleted=false",Integer.class,username)!=1)throw Values.bad("只能添加启用的已有用户");
    int changed=db.update("UPDATE project_members SET member_role=? WHERE project_id=? AND username=?",input.role(),id,username);
    if(changed==0)db.update("INSERT INTO project_members(project_id,username,member_role) VALUES(?,?,?)",id,username,input.role());
    access.audit(user.getName(),"PROJECT_MEMBER_CHANGED",id);return members(id,user);
  }
  @DeleteMapping("/{id}/members/{username}") @ResponseStatus(HttpStatus.NO_CONTENT) @Transactional(isolation=Isolation.READ_COMMITTED) public void remove(@PathVariable String id,@PathVariable String username,Principal user){
    access.lockProject(id);access.own(id,user.getName());
    if(db.queryForObject("SELECT COUNT(*) FROM projects WHERE id=? AND owner_username=?",Integer.class,id,username)>0)throw Values.conflict("不能移除项目所有者");
    if(db.update("DELETE FROM project_members WHERE project_id=? AND username=?",id,username)!=1)throw Values.missing();
    access.audit(user.getName(),"PROJECT_MEMBER_REMOVED",id);
  }
  private Map<String,Object> get(String id,String user){
    access.view(id,user);var rows=db.queryForList("SELECT * FROM projects WHERE id=? AND deleted=false",id);
    if(rows.isEmpty())throw Values.missing();return decorate(rows.getFirst(),user);
  }
  private Map<String,Object> decorate(Map<String,Object> row,String user){
    var result=Values.camel(row);
    if(result.get("archivedAt") instanceof Timestamp timestamp)result.put("archivedAt",timestamp.toInstant().toString());
    result.put("currentRole",access.projectRole(row.get("id").toString(),user));return result;
  }
  private static int revision(Object value){
    if(!(value instanceof Integer||value instanceof Long||value instanceof java.math.BigInteger))throw Values.bad("revision必须为非负JSON整数");
    try{int revision=new java.math.BigInteger(value.toString()).intValueExact();if(revision<0||revision==Integer.MAX_VALUE)throw new ArithmeticException();return revision;}
    catch(ArithmeticException error){throw Values.bad("revision超出支持范围");}
  }
  private boolean hasActiveTasks(String id){
    if(db.queryForObject("SELECT COUNT(*) FROM task_runs WHERE project_id=? AND status IN ('QUEUED','RUNNING','CANCEL_REQUESTED')",Integer.class,id)>0)return true;
    // Before V4 the legacy summary planner persisted projectId only inside payload.
    return db.queryForList("SELECT payload FROM task_runs WHERE project_id IS NULL AND status IN ('QUEUED','RUNNING','CANCEL_REQUESTED')").stream()
        .anyMatch(row->id.equals(Values.object(row.get("payload")).get("projectId")));
  }
}
