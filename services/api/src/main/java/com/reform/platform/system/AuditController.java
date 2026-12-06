package com.reform.platform.system;

import java.security.Principal;
import java.util.ArrayList;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import com.reform.platform.auth.Access;
import com.reform.platform.common.Api;
import com.reform.platform.common.Values;
import com.reform.platform.common.DatabaseTimes;

@RestController @RequestMapping("/api/v1/audit")
public class AuditController {
  private final JdbcTemplate db;private final Access access;
  private final DatabaseTimes times;
  public AuditController(JdbcTemplate db,Access access,DatabaseTimes times){this.db=db;this.access=access;this.times=times;}
  @GetMapping public Object list(Principal user,@RequestParam(required=false) String projectId,@RequestParam(defaultValue="") String q,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int size){
    Values.page(page);Values.size(size);List<Object> args=new ArrayList<>();
    String where="(e.actor LIKE ? ESCAPE '!' OR e.action_name LIKE ? ESCAPE '!' OR e.resource_id LIKE ? ESCAPE '!')";args.add(Values.like(q));args.add(Values.like(q));args.add(Values.like(q));
    if(projectId!=null&&!projectId.isBlank()){
      access.view(projectId,user.getName());
      where+=" AND (e.resource_id=? OR EXISTS(SELECT 1 FROM assets a WHERE a.id=e.resource_id AND a.project_id=?) OR EXISTS(SELECT 1 FROM task_runs t WHERE t.id=e.resource_id AND t.project_id=?) OR EXISTS(SELECT 1 FROM repair_plans p JOIN assets a ON a.id=p.asset_id WHERE p.id=e.resource_id AND a.project_id=?) OR EXISTS(SELECT 1 FROM asset_versions v JOIN assets a ON a.id=v.asset_id WHERE v.id=e.resource_id AND a.project_id=?) OR EXISTS(SELECT 1 FROM repair_templates rt WHERE rt.id=e.resource_id AND rt.project_id=?) OR EXISTS(SELECT 1 FROM upload_sessions us WHERE us.id=e.resource_id AND us.project_id=?))";
      for(int i=0;i<7;i++)args.add(projectId);
    }else access.requireAdmin(user.getName());
    Long count=db.queryForObject("SELECT COUNT(*) FROM audit_events e WHERE "+where,Long.class,args.toArray());
    args.add(size);args.add((page-1)*size);
    var rows=db.queryForList("SELECT e.id,e.actor,e.action_name,e.resource_id,e.created_at,"+times.epochColumn("e.created_at")+" FROM audit_events e WHERE "+where+" ORDER BY e.created_at DESC,e.id DESC LIMIT ? OFFSET ?",args.toArray());
    var items=Values.camelList(rows);items.forEach(DatabaseTimes::normalizeCreatedAt);
    return Api.data(Values.page(items,count,page,size));
  }
}
