package com.reform.platform.task;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;
import java.util.Set;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import com.reform.platform.asset.WorkflowService;
import com.reform.platform.asset.VersionContextService;
import com.reform.platform.auth.Access;
import com.reform.platform.common.Values;
import com.reform.platform.vision.ReferenceVisionService;
@Service
public class TaskService {
  private final JdbcTemplate db;
  private final WorkflowService flow;
  private final Access access;
  private final ReferenceVisionService vision;
  private static final Set<String> WORKER_TYPES=Set.of("SYSTEM_PROBE","ANALYZE_MODEL","REPAIR_MODEL");
  private static final JsonMapper JSON=JsonMapper.builder().build();
  public TaskService(JdbcTemplate db,WorkflowService flow,Access access,ReferenceVisionService vision){this.db=db;this.flow=flow;this.access=access;this.vision=vision;}
  @Transactional(isolation=Isolation.READ_COMMITTED) public String create(String username,Map<String,Object> payload){
    return insert(username,"SYSTEM_PROBE",payload,3);
  }
  @Transactional(isolation=Isolation.READ_COMMITTED) public String createPlan(String username,Map<String,Object> payload){
    return insert(username,"AGENT_PLAN",payload,1);
  }
  private String insert(String username,String type,Map<String,Object> payload,int maxAttempts){
    String projectId=null;
    if(payload.containsKey("projectId")){
      if(!(payload.get("projectId") instanceof String project)||project.isBlank()||project.length()>64)throw Values.bad("projectId不合法");
      projectId=project;access.edit(projectId,username);
    }
    String encoded=JSON.writeValueAsString(payload);
    if(encoded.length()>16384)throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"任务参数过大");
    String id=UUID.randomUUID().toString();
    db.update("INSERT INTO task_runs(id,owner_username,task_type,payload,status,max_attempts,project_id,created_at,updated_at) VALUES(?,?,?,?,'QUEUED',?,?,?,?)",
      id,username,type,encoded,maxAttempts,projectId,now(),now());
    audit(username,"TASK_CREATED",id);return id;
  }
  public Map<String,Object> get(String id,String username){
    var rows=db.queryForList("SELECT id,task_type,status,attempt,payload,result_json,error_code,project_id,asset_id,input_version_id,plan_id,owner_username,created_at,updated_at FROM task_runs WHERE id=?",id);
    if(rows.isEmpty())throw new ResponseStatusException(HttpStatus.NOT_FOUND,"任务不存在或无访问权限");
    var row=rows.getFirst();authorize(row,username,false);vision.authorizeTaskResult(row,username);return jobRow(row,username);
  }
  public Map<String,Object> list(String user,String project,String status,String q,int page,int size){
    Values.page(page);Values.size(size);
    String where="((t.project_id IS NULL AND t.owner_username=?) OR EXISTS(SELECT 1 FROM projects p WHERE p.id=t.project_id AND p.deleted=false AND (?=true OR p.owner_username=? OR EXISTS(SELECT 1 FROM project_members m WHERE m.project_id=p.id AND m.username=?))))";
    List<Object> args=new ArrayList<>(List.of(user,access.admin(user),user,user));
    if(project!=null&&!project.isBlank()){access.view(project,user);where+=" AND t.project_id=?";args.add(project);}
    if(status!=null&&!status.isBlank()){if(!Set.of("QUEUED","RUNNING","COMPLETED","FAILED","CANCELLED","CANCEL_REQUESTED").contains(status))throw Values.bad("未知任务状态");where+=" AND t.status=?";args.add(status);}
    where+=" AND (t.task_type LIKE ? ESCAPE '!' OR t.id LIKE ? ESCAPE '!')";args.add(Values.like(q));args.add(Values.like(q));
    Long count=db.queryForObject("SELECT COUNT(*) FROM task_runs t WHERE "+where,Long.class,args.toArray());
    args.add(size);args.add((page-1)*size);
    var rows=db.queryForList("SELECT t.id,t.task_type,t.status,t.attempt,t.payload,t.result_json,t.error_code,t.project_id,t.asset_id,t.input_version_id,t.plan_id,t.owner_username,t.created_at,t.updated_at FROM task_runs t WHERE "+where+" ORDER BY t.created_at DESC LIMIT ? OFFSET ?",args.toArray());
    return Values.page(rows.stream().map(row->jobRow(row,user)).toList(),count,page,size);
  }
  private Map<String,Object> jobRow(Map<String,Object> row,String user){
    var result=new LinkedHashMap<>(row);result.putAll(Values.camel(row));result.put("type",row.get("task_type"));
    var payload=Values.object(row.get("payload"));result.remove("payload");
    result.put("templateSnapshot",payload.get("templateSnapshot") instanceof Map<?,?>?Values.object(payload.get("templateSnapshot")):null);
    if(!"SYSTEM_PROBE".equals(row.get("task_type"))&&payload.get("assetVersionId") instanceof String&&(payload.containsKey("selectionContext")||payload.containsKey("references")))result.put("contextSnapshot",VersionContextService.fromPayload(payload));
    result.put("result",row.get("result_json")==null?null:Values.object(row.get("result_json")));
    if(!vision.mayReadTaskResult(row,user)){
      result.remove("result_json");result.remove("resultJson");result.put("result",null);result.put("resultRestricted",true);
    }
    return result;
  }
  private void authorize(Map<String,Object> row,String user,boolean write){
    if(row.get("project_id")!=null){if(write)access.edit(row.get("project_id").toString(),user);else access.view(row.get("project_id").toString(),user);}
    else if(!row.get("owner_username").equals(user))throw Values.missing();
  }
  @Transactional public Map<String,Object> claim(String workerId,List<String> capabilities){
    var accepted=capabilities.stream().filter(WORKER_TYPES::contains).distinct().toList();
    if(accepted.isEmpty())return null;
    String slots=String.join(",",java.util.Collections.nCopies(accepted.size(),"?"));
    var rows=db.queryForList("SELECT task_type FROM task_runs WHERE status='QUEUED' AND task_type IN ("+slots+") ORDER BY created_at,id LIMIT 1",accepted.toArray());
    if(rows.isEmpty())return null;return claimType(workerId,rows.getFirst().get("task_type").toString());
  }
  @Transactional public Map<String,Object> claimPlan(String runnerId){
    return claimType(runnerId,"AGENT_PLAN");
  }
  @Transactional public Map<String,Object> claimHarness(String runnerId,List<String> capabilities){
    var accepted=capabilities.stream().filter(type->type.equals("AGENT_PLAN")||(type.equals(ReferenceVisionService.TYPE)&&vision.available())).distinct().toList();
    if(accepted.isEmpty())return null;
    String slots=String.join(",",java.util.Collections.nCopies(accepted.size(),"?"));
    var next=db.queryForList("SELECT task_type FROM task_runs WHERE status='QUEUED' AND task_type IN ("+slots+") ORDER BY created_at,id LIMIT 1",accepted.toArray());
    return next.isEmpty()?null:claimType(runnerId,next.getFirst().get("task_type").toString());
  }
  private Map<String,Object> claimType(String workerId,String type){
    var rows=db.queryForList("SELECT id,task_type,payload,attempt FROM task_runs WHERE status='QUEUED' AND task_type=? ORDER BY created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED",type);
    if(rows.isEmpty())return null;
    var row=rows.getFirst();String id=row.get("id").toString(),token=UUID.randomUUID().toString();
    int attempt=((Number)row.get("attempt")).intValue()+1;
    db.update("UPDATE task_runs SET status='RUNNING',worker_id=?,lease_token=?,lease_until=?,attempt=?,updated_at=? WHERE id=? AND status='QUEUED'",
      workerId,token,Timestamp.from(Instant.now().plusSeconds(30)),attempt,now(),id);
    audit(workerId,"TASK_CLAIMED",id);
    if(type.equals(ReferenceVisionService.TYPE))vision.state(id,"RUNNING",null);
    return Map.of("id",id,"type",row.get("task_type"),"payload",VersionContextService.executionPayload(Values.object(row.get("payload"))),"leaseToken",token,"leaseSeconds",30,"attempt",attempt);
  }
  @Transactional public void heartbeat(String id,String token){
    var row=flow.requireLease(id,token,WORKER_TYPES);heartbeatTyped(id,token,row.get("task_type").toString());
  }
  public void heartbeatTyped(String id,String token,String type){
    int count=db.update("UPDATE task_runs SET lease_until=?,updated_at=? WHERE id=? AND lease_token=? AND task_type=? AND status='RUNNING' AND lease_until>?",
      Timestamp.from(Instant.now().plusSeconds(30)),now(),id,token,type,now()); requireLease(count);
    db.update("UPDATE worker_nodes SET last_seen=? WHERE worker_id=(SELECT worker_id FROM task_runs WHERE id=?)",now(),id);
  }
  public String harnessType(String id){
    var rows=db.queryForList("SELECT task_type FROM task_runs WHERE id=?",id);
    if(rows.isEmpty()||!Set.of("AGENT_PLAN",ReferenceVisionService.TYPE).contains(rows.getFirst().get("task_type")))throw Values.conflict("任务不是受支持的Harness类型");
    return rows.getFirst().get("task_type").toString();
  }
  @Transactional(isolation=Isolation.READ_COMMITTED) public void heartbeatHarness(String id,String token){
    String type=harnessType(id);if(type.equals(ReferenceVisionService.TYPE))vision.activeLease(id,token);heartbeatTyped(id,token,type);
  }
  @Transactional(isolation=Isolation.READ_COMMITTED) public void completeHarness(String id,String token,Map<String,Object> result){
    if(harnessType(id).equals("AGENT_PLAN")){completePlan(id,token,result);return;}
    var task=vision.activeLease(id,token);var checked=vision.publish(task,result);completeResult(task,token,checked);
  }
  @Transactional public void complete(String id,String token,Map<String,Object> result){
    var task=flow.requireLease(id,token,WORKER_TYPES);completeResult(task,token,result);
  }
  @Transactional public void completePlan(String id,String token,Map<String,Object> result){
    var task=flow.requireLease(id,token,Set.of("AGENT_PLAN"));
    var payload=JSON.readValue(task.get("payload").toString(),Map.class);
    com.reform.platform.agent.PlanResultValidator.validate(result,payload.get("assetVersionId").toString(),payload.getOrDefault("evidenceSource","USER_PROVIDED_SUMMARY").toString());
    completeResult(task,token,result);
  }
  private void completeResult(Map<String,Object> task,String token,Map<String,Object> supplied){
    String id=task.get("id").toString(),type=task.get("task_type").toString();
    Map<String,Object> result=new LinkedHashMap<>(supplied);
    int max=type.equals("ANALYZE_MODEL")?4*1024*1024:type.equals("REPAIR_MODEL")?128*1024:32768;
    if(Values.encode(result).length()>max)throw Values.bad("任务结果超过允许大小");
    flow.publish(task,token,result);
    String encoded=JSON.writeValueAsString(result);
    int count=db.update("UPDATE task_runs SET status='COMPLETED',result_json=?,lease_token=NULL,lease_until=NULL,updated_at=? WHERE id=? AND lease_token=? AND task_type=? AND status='RUNNING' AND lease_until>?",
      encoded,now(),id,token,type,now());requireLease(count);audit(Set.of("AGENT_PLAN",ReferenceVisionService.TYPE).contains(type)?"harness":"worker","TASK_COMPLETED",id);
  }
  @Transactional public void fail(String id,String token,String code){
    var task=flow.requireLease(id,token,WORKER_TYPES);failTyped(id,token,code,task.get("task_type").toString());
  }
  @Transactional public void failTyped(String id,String token,String code,String type){
    var task=flow.requireLease(id,token,Set.of(type));
    if(!code.matches("[A-Z0-9_]{1,80}"))throw Values.bad("错误码只接受大写字母、数字和下划线");
    int count=db.update("UPDATE task_runs SET status='FAILED',error_code=?,lease_token=NULL,lease_until=NULL,updated_at=? WHERE id=? AND lease_token=? AND task_type=? AND status='RUNNING' AND lease_until>?",
      code,now(),id,token,type,now());requireLease(count);flow.failed(task,"FAILED");
    if(type.equals(ReferenceVisionService.TYPE))vision.state(id,"FAILED",code);
    audit(Set.of("AGENT_PLAN",ReferenceVisionService.TYPE).contains(type)?"harness":"worker","TASK_FAILED",id);
  }
  @Transactional(isolation=Isolation.READ_COMMITTED) public void cancel(String id,String username){
    var located=db.queryForList("SELECT * FROM task_runs WHERE id=?",id);if(located.isEmpty())throw Values.missing();
    var first=located.getFirst();authorize(first,username,false);
    String project=first.get("project_id")==null?null:first.get("project_id").toString();
    if(project==null&&Values.object(first.get("payload")).get("projectId") instanceof String legacy)project=legacy;
    if(project!=null)access.edit(project,username);
    var rows=db.queryForList("SELECT * FROM task_runs WHERE id=? FOR UPDATE",id);if(rows.isEmpty())throw Values.missing();var task=rows.getFirst();authorize(task,username,true);
    db.update("UPDATE task_runs SET status=CASE WHEN status='QUEUED' THEN 'CANCELLED' ELSE 'CANCEL_REQUESTED' END,updated_at=? WHERE id=? AND status IN ('QUEUED','RUNNING')",now(),id);
    if(task.get("status").equals("QUEUED"))flow.failed(task,"CANCELLED");
    if(ReferenceVisionService.TYPE.equals(task.get("task_type"))&&Set.of("QUEUED","RUNNING").contains(task.get("status")))
      vision.state(id,task.get("status").equals("QUEUED")?"CANCELLED":"CANCEL_REQUESTED",null);
    audit(username,"TASK_CANCEL_REQUESTED",id);
  }
  @Scheduled(fixedDelay=15000) @Transactional public void recoverExpired(){
    var expired=db.queryForList("SELECT * FROM task_runs WHERE status IN ('RUNNING','CANCEL_REQUESTED') AND lease_until<? FOR UPDATE",now());
    for(var task:expired)if(ReferenceVisionService.TYPE.equals(task.get("task_type"))){
      boolean cancelled=task.get("status").equals("CANCEL_REQUESTED");
      vision.state(task.get("id").toString(),cancelled?"CANCELLED":"FAILED",cancelled?null:"LEASE_EXPIRED");
      if(!cancelled)db.update("UPDATE task_runs SET error_code='LEASE_EXPIRED' WHERE id=?",task.get("id"));
    }
    for(var task:expired)if(task.get("status").equals("CANCEL_REQUESTED")||((Number)task.get("attempt")).intValue()>=((Number)task.get("max_attempts")).intValue())flow.failed(task,task.get("status").equals("CANCEL_REQUESTED")?"CANCELLED":"FAILED");
    db.update("UPDATE task_runs SET status=CASE WHEN status='CANCEL_REQUESTED' THEN 'CANCELLED' WHEN task_type='REFERENCE_VISION' THEN 'FAILED' WHEN attempt>=max_attempts THEN 'FAILED' ELSE 'QUEUED' END,lease_token=NULL,worker_id=NULL,lease_until=NULL,updated_at=? WHERE status IN ('RUNNING','CANCEL_REQUESTED') AND lease_until<?",now(),now());
  }
  public void workerSeen(String workerId,List<String> capabilities){
    String encoded=JSON.writeValueAsString(capabilities);
    int changed=db.update("UPDATE worker_nodes SET capabilities=?,last_seen=? WHERE worker_id=?",encoded,now(),workerId);
    if(changed==0){try{db.update("INSERT INTO worker_nodes(worker_id,capabilities,last_seen) VALUES(?,?,?)",workerId,encoded,now());}
      catch(org.springframework.dao.DuplicateKeyException ignored){db.update("UPDATE worker_nodes SET capabilities=?,last_seen=? WHERE worker_id=?",encoded,now(),workerId);}}
  }
  private void requireLease(int count){if(count!=1)throw new ResponseStatusException(HttpStatus.CONFLICT,"任务租约已失效、已取消或结果已提交");}
  private void audit(String actor,String action,String id){db.update("INSERT INTO audit_events(actor,action_name,resource_id) VALUES(?,?,?)",actor,action,id);}
  private Timestamp now(){return Timestamp.from(Instant.now());}
}
