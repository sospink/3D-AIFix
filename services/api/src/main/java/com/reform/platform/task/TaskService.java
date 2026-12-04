package com.reform.platform.task;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;
@Service
public class TaskService {
  private final JdbcTemplate db;
  private static final JsonMapper JSON=JsonMapper.builder().build();
  public TaskService(JdbcTemplate db){this.db=db;}
  @Transactional public String create(String username,Map<String,Object> payload){
    return insert(username,"SYSTEM_PROBE",payload,3);
  }
  @Transactional public String createPlan(String username,Map<String,Object> payload){
    return insert(username,"AGENT_PLAN",payload,1);
  }
  private String insert(String username,String type,Map<String,Object> payload,int maxAttempts){
    String encoded=JSON.writeValueAsString(payload);
    if(encoded.length()>16384)throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"任务参数过大");
    String id=UUID.randomUUID().toString();
    db.update("INSERT INTO task_runs(id,owner_username,task_type,payload,status,max_attempts,created_at,updated_at) VALUES(?,?,?,?,'QUEUED',?,?,?)",
      id,username,type,encoded,maxAttempts,now(),now());
    audit(username,"TASK_CREATED",id);return id;
  }
  public Map<String,Object> get(String id,String username){
    var rows=db.queryForList("SELECT id,task_type,status,attempt,result_json,error_code,created_at,updated_at FROM task_runs WHERE id=? AND owner_username=?",id,username);
    if(rows.isEmpty())throw new ResponseStatusException(HttpStatus.NOT_FOUND,"任务不存在或无访问权限");
    return rows.getFirst();
  }
  @Transactional public Map<String,Object> claim(String workerId,List<String> capabilities){
    if(!capabilities.contains("SYSTEM_PROBE"))return null;
    return claimType(workerId,"SYSTEM_PROBE");
  }
  @Transactional public Map<String,Object> claimPlan(String runnerId){
    return claimType(runnerId,"AGENT_PLAN");
  }
  private Map<String,Object> claimType(String workerId,String type){
    var rows=db.queryForList("SELECT id,task_type,payload,attempt FROM task_runs WHERE status='QUEUED' AND task_type=? ORDER BY created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED",type);
    if(rows.isEmpty())return null;
    var row=rows.getFirst();String id=row.get("id").toString(),token=UUID.randomUUID().toString();
    int attempt=((Number)row.get("attempt")).intValue()+1;
    db.update("UPDATE task_runs SET status='RUNNING',worker_id=?,lease_token=?,lease_until=?,attempt=?,updated_at=? WHERE id=? AND status='QUEUED'",
      workerId,token,Timestamp.from(Instant.now().plusSeconds(30)),attempt,now(),id);
    audit(workerId,"TASK_CLAIMED",id);
    return Map.of("id",id,"type",row.get("task_type"),"payload",JSON.readValue(row.get("payload").toString(),Map.class),"leaseToken",token,"leaseSeconds",30,"attempt",attempt);
  }
  public void heartbeat(String id,String token){
    heartbeatTyped(id,token,"SYSTEM_PROBE");
  }
  public void heartbeatTyped(String id,String token,String type){
    int count=db.update("UPDATE task_runs SET lease_until=?,updated_at=? WHERE id=? AND lease_token=? AND task_type=? AND status='RUNNING' AND lease_until>?",
      Timestamp.from(Instant.now().plusSeconds(30)),now(),id,token,type,now()); requireLease(count);
    db.update("UPDATE worker_nodes SET last_seen=? WHERE worker_id=(SELECT worker_id FROM task_runs WHERE id=?)",now(),id);
  }
  @Transactional public void complete(String id,String token,Map<String,Object> result){
    completeResult(id,token,result,"SYSTEM_PROBE");
  }
  @Transactional public void completePlan(String id,String token,Map<String,Object> result){
    var rows=db.queryForList("SELECT payload FROM task_runs WHERE id=? AND task_type='AGENT_PLAN' AND lease_token=? AND status='RUNNING' AND lease_until>?",id,token,now());
    if(rows.isEmpty())requireLease(0);
    var payload=JSON.readValue(rows.getFirst().get("payload").toString(),Map.class);
    com.reform.platform.agent.PlanResultValidator.validate(result,payload.get("assetVersionId").toString());
    completeResult(id,token,result,"AGENT_PLAN");
  }
  private void completeResult(String id,String token,Map<String,Object> result,String type){
    String encoded=JSON.writeValueAsString(result);
    if(encoded.length()>32768)throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"探针结果过大");
    int count=db.update("UPDATE task_runs SET status='COMPLETED',result_json=?,lease_token=NULL,lease_until=NULL,updated_at=? WHERE id=? AND lease_token=? AND task_type=? AND status='RUNNING' AND lease_until>?",
      encoded,now(),id,token,type,now());requireLease(count);audit(type.equals("AGENT_PLAN")?"harness":"worker","TASK_COMPLETED",id);
  }
  @Transactional public void fail(String id,String token,String code){
    failTyped(id,token,code,"SYSTEM_PROBE");
  }
  @Transactional public void failTyped(String id,String token,String code,String type){
    int count=db.update("UPDATE task_runs SET status='FAILED',error_code=?,lease_token=NULL,lease_until=NULL,updated_at=? WHERE id=? AND lease_token=? AND task_type=? AND status='RUNNING' AND lease_until>?",
      code,now(),id,token,type,now());requireLease(count);audit(type.equals("AGENT_PLAN")?"harness":"worker","TASK_FAILED",id);
  }
  @Transactional public void cancel(String id,String username){
    get(id,username);
    db.update("UPDATE task_runs SET status=CASE WHEN status='QUEUED' THEN 'CANCELLED' ELSE 'CANCEL_REQUESTED' END,updated_at=? WHERE id=? AND owner_username=? AND status IN ('QUEUED','RUNNING')",now(),id,username);
    audit(username,"TASK_CANCEL_REQUESTED",id);
  }
  @Scheduled(fixedDelay=15000) @Transactional public void recoverExpired(){
    db.update("UPDATE task_runs SET status=CASE WHEN status='CANCEL_REQUESTED' THEN 'CANCELLED' WHEN attempt>=max_attempts THEN 'FAILED' ELSE 'QUEUED' END,lease_token=NULL,worker_id=NULL,lease_until=NULL,updated_at=? WHERE status IN ('RUNNING','CANCEL_REQUESTED') AND lease_until<?",now(),now());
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
