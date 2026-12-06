package com.reform.platform.auth;

import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import com.reform.platform.common.Values;

@Service
public class Access {
  private final JdbcTemplate db;
  public Access(JdbcTemplate db){this.db=db;}
  public boolean admin(String username){
    return db.queryForObject("SELECT COUNT(*) FROM app_users WHERE username=? AND enabled=true AND deleted=false AND role_name='ADMIN'",Integer.class,username)>0;
  }
  public void requireAdmin(String username){if(!admin(username))throw Values.forbidden();}
  public void lockProject(String id){if(db.queryForList("SELECT id FROM projects WHERE id=? AND deleted=false FOR UPDATE",id).isEmpty())throw Values.missing();}
  public boolean isProjectActive(String id){
    var rows=db.queryForList("SELECT status FROM projects WHERE id=? AND deleted=false",id);
    if(rows.isEmpty())throw Values.missing();return "ACTIVE".equals(rows.getFirst().get("status"));
  }
  /** Writers retain this project-row lock until their surrounding business transaction commits. */
  public void requireActiveProject(String id){
    var rows=db.queryForList("SELECT status FROM projects WHERE id=? AND deleted=false FOR UPDATE",id);
    if(rows.isEmpty())throw Values.missing();
    if(!"ACTIVE".equals(rows.getFirst().get("status")))throw Values.conflict("项目已归档，仅可查看和下载；请先恢复项目后再修改");
  }
  public String projectRole(String projectId,String username){
    var rows=db.queryForList("SELECT owner_username FROM projects WHERE id=? AND deleted=false",projectId);
    if(rows.isEmpty())throw Values.missing();
    if(admin(username))return "OWNER";
    if(rows.getFirst().get("owner_username").equals(username))return "OWNER";
    var memberships=db.queryForList("SELECT member_role FROM project_members WHERE project_id=? AND username=?",projectId,username);
    if(memberships.isEmpty())throw Values.missing();
    return memberships.getFirst().get("member_role").toString();
  }
  public void view(String projectId,String user){projectRole(projectId,user);}
  public void edit(String projectId,String user){lockProject(projectId);if(!Set.of("OWNER","EDITOR").contains(projectRole(projectId,user)))throw Values.forbidden();requireActiveProject(projectId);}
  public void review(String projectId,String user){lockProject(projectId);if(!Set.of("OWNER","REVIEWER").contains(projectRole(projectId,user)))throw Values.forbidden();requireActiveProject(projectId);}
  public void own(String projectId,String user){if(!projectRole(projectId,user).equals("OWNER"))throw Values.forbidden();}
  public void audit(String user,String action,String resource){db.update("INSERT INTO audit_events(actor,action_name,resource_id) VALUES(?,?,?)",user,action,resource);}
  public void invalidate(String username){db.update("DELETE FROM SPRING_SESSION WHERE PRINCIPAL_NAME=?",username);}
}
