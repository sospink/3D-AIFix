package com.reform.platform.vision;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import com.reform.platform.asset.VersionContextService;
import com.reform.platform.asset.WorkflowService;
import com.reform.platform.auth.Access;
import com.reform.platform.common.Values;
import com.reform.platform.project.DownloadPolicyService;
import com.reform.platform.storage.ObjectStorageService;

@Service
public class ReferenceVisionService {
  public static final String TYPE="REFERENCE_VISION";
  public static final int MAX_MANUAL_NOTE_CHARS=1600;
  private static final Set<String> RESULT_FIELDS=Set.of("kind","requestId","assetVersionId","referenceId","sourceSha256","normalizedSha256","provider","model","result");
  private final JdbcTemplate db;private final Access access;private final DownloadPolicyService downloads;
  private final VersionContextService contexts;private final WorkflowService flow;private final ObjectStorageService storage;
  private final boolean enabled,supported,harnessEnabled;private final String provider,model,proxyKey;
  public ReferenceVisionService(JdbcTemplate db,Access access,DownloadPolicyService downloads,VersionContextService contexts,
      WorkflowService flow,ObjectStorageService storage,@Value("${app.vision.enabled:false}") boolean enabled,
      @Value("${app.vision.proxy-supported:false}") boolean supported,@Value("${app.harness-enabled:false}") boolean harnessEnabled,
      @Value("${HARNESS_PROVIDER:deepseek}") String provider,@Value("${AI_PROXY_MODEL:}") String model,@Value("${AI_PROXY_API_KEY:}") String proxyKey){
    this.db=db;this.access=access;this.downloads=downloads;this.contexts=contexts;this.flow=flow;this.storage=storage;
    this.enabled=enabled;this.supported=supported;this.harnessEnabled=harnessEnabled;this.provider=provider;this.model=model;this.proxyKey=proxyKey;
  }
  public boolean available(){return enabled&&supported&&harnessEnabled&&provider.equals("proxy")&&!proxyKey.isBlank()&&!model.isBlank()&&model.length()<=120;}
  public Map<String,Object> capabilities(){
    String reason=!enabled?"FEATURE_DISABLED":!harnessEnabled?"HARNESS_DISABLED":!provider.equals("proxy")?"PROVIDER_NOT_SUPPORTED":
        proxyKey.isBlank()||model.isBlank()||model.length()>120?"PROXY_NOT_CONFIGURED":!supported?"PROXY_IMAGE_UNCONFIRMED":"AVAILABLE";
    return Map.of("enabled",enabled,"available",available(),"provider","proxy","model",model,"proxyImageSupported",supported,
        "reason",reason,"maxImageEdge",VisionThumbnail.MAX_EDGE,"maxThumbnailBytes",VisionThumbnail.MAX_BYTES,"maxManualNoteChars",MAX_MANUAL_NOTE_CHARS);
  }
  private void requireAvailable(){if(!available())throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"参考图理解未启用或当前模型路线尚未确认支持图片");}
  @Transactional(isolation=Isolation.READ_COMMITTED)
  public Map<String,Object> create(String asset,String version,String reference,Map<String,Object> input,String user){
    if(!input.keySet().equals(Set.of("revision","consent","idempotencyKey","expectedProvider","expectedModel"))||!Boolean.TRUE.equals(input.get("consent")))throw Values.bad("必须明确同意发送参考图，并提供revision、幂等键及已核对的目标模型");
    int expected=revision(input.get("revision"));String key=text(input.get("idempotencyKey"),128,"幂等键");
    String expectedProvider=text(input.get("expectedProvider"),32,"已核对的服务商"),expectedModel=text(input.get("expectedModel"),120,"已核对的模型");
    if(!key.matches("[A-Za-z0-9_-]{16,128}"))throw Values.bad("幂等键需为16至128位安全字母、数字或连字符");
    var binding=binding(asset,version,reference,user,true,true);
    String project=binding.get("project_id").toString();
    var repeated=db.queryForList("SELECT * FROM vision_requests WHERE project_id=? AND requested_by=? AND idempotency_key=? FOR UPDATE",project,user,key);
    if(!repeated.isEmpty()){
      var previous=repeated.getFirst();
      if(!asset.equals(previous.get("asset_id"))||!version.equals(previous.get("asset_version_id"))||!reference.equals(previous.get("reference_id"))||
          expected!=((Number)previous.get("context_revision")).intValue()||!expectedProvider.equals(previous.get("provider_name"))||
          !expectedModel.equals(previous.get("model_name")))throw Values.conflict("相同幂等键不能用于不同参考图、模型或上下文");
      return view(previous,user);
    }
    requireAvailable();
    if(!expectedProvider.equals(provider)||!expectedModel.equals(model))throw Values.conflict("视觉模型配置已改变，请重新核对模型与发送同意");
    requireCurrent(binding,expected);
    if(db.queryForObject("SELECT COUNT(*) FROM task_runs WHERE asset_id=? AND status IN ('QUEUED','RUNNING','CANCEL_REQUESTED')",Integer.class,asset)>0)
      throw Values.conflict("资产仍有活动任务，请结束后再理解参考图");
    if(db.queryForObject("SELECT COUNT(*) FROM asset_references WHERE asset_version_id=? AND deleted=false",Integer.class,version)>=12)
      throw Values.conflict("参考资料已达到12条上限，请先整理后再理解参考图，以保留人工引用空间");
    String id=UUID.randomUUID().toString(),task=UUID.randomUUID().toString();Instant consent=Instant.now().truncatedTo(java.time.temporal.ChronoUnit.MILLIS);
    var payload=payload(id,project,asset,version,reference,binding.get("sha256").toString(),expected,"proxy",model,consent);
    db.update("INSERT INTO task_runs(id,owner_username,task_type,payload,status,max_attempts,project_id,asset_id,input_version_id,created_at,updated_at) VALUES(?,?,?,?,'QUEUED',1,?,?,?,?,?)",
        task,user,TYPE,Values.encode(payload),project,asset,version,Timestamp.from(consent),Timestamp.from(consent));
    db.update("INSERT INTO vision_requests(id,project_id,asset_id,asset_version_id,reference_id,task_id,idempotency_key,source_sha256,context_revision,provider_name,model_name,requested_by,consent_at,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?, ?,?,'QUEUED',?,?)",
        id,project,asset,version,reference,task,key,binding.get("sha256"),expected,"proxy",model,user,Timestamp.from(consent),Timestamp.from(consent),Timestamp.from(consent));
    access.audit(user,"REFERENCE_VISION_REQUESTED",asset);return view(request(id),user);
  }
  public Map<String,Object> get(String id,String user){
    var row=request(id);authorizeRead(row,user);var result=view(row,user);authorizeRead(row,user);return result;
  }
  public Map<String,Object> list(String asset,String version,String reference,int page,int size,String user){
    Values.page(page);Values.size(size);
    String project=scope(asset,version,user,false).get("project_id").toString();downloads.require(project,"REFERENCE",user);
    if(reference!=null)binding(asset,version,reference,user,false,true);
    String where="asset_id=? AND asset_version_id=?";var args=new ArrayList<Object>(List.of(asset,version));
    if(reference!=null){where+=" AND reference_id=?";args.add(reference);}
    Long total=db.queryForObject("SELECT COUNT(*) FROM vision_requests WHERE "+where,Long.class,args.toArray());
    args.add(size);args.add((page-1)*size);
    var rows=db.queryForList("SELECT * FROM vision_requests WHERE "+where+" ORDER BY created_at DESC,id LIMIT ? OFFSET ?",args.toArray());
    var items=rows.stream().map(row->view(row,user)).toList();
    downloads.require(project,"REFERENCE",user);
    return Values.page(items,total,page,size);
  }
  /** Called by TaskService inside its transaction: project/asset locks precede the task lease lock. */
  public Map<String,Object> activeLease(String taskId,String lease){
    requireAvailable();var request=requestForTask(taskId);
    if(!provider.equals(request.get("provider_name"))||!model.equals(request.get("model_name")))throw Values.conflict("本次视觉请求的模型配置已改变，不能改用其他模型执行");
    var binding=binding(request.get("asset_id").toString(),request.get("asset_version_id").toString(),request.get("reference_id").toString(),request.get("requested_by").toString(),true,false);
    requireCurrent(binding,((Number)request.get("context_revision")).intValue());
    if(!request.get("source_sha256").equals(binding.get("sha256")))throw Values.conflict("参考图片来源已改变，请重新申请理解");
    var task=flow.requireLease(taskId,lease,Set.of(TYPE));
    if(!request.get("requested_by").equals(task.get("owner_username"))||!request.get("project_id").equals(task.get("project_id"))||!request.get("asset_id").equals(task.get("asset_id"))||
        !request.get("asset_version_id").equals(task.get("input_version_id")))throw Values.conflict("视觉任务与请求来源关系不一致");
    var expectedPayload=payload(request.get("id").toString(),request.get("project_id").toString(),request.get("asset_id").toString(),
        request.get("asset_version_id").toString(),request.get("reference_id").toString(),request.get("source_sha256").toString(),
        ((Number)request.get("context_revision")).intValue(),request.get("provider_name").toString(),request.get("model_name").toString(),
        ((Timestamp)request.get("consent_at")).toInstant());
    if(!expectedPayload.equals(Values.object(task.get("payload"))))
      throw Values.conflict("视觉任务来源快照不一致");
    return task;
  }
  @Transactional(isolation=Isolation.READ_COMMITTED)
  public VisionThumbnail.Image image(String taskId,String lease){
    activeLease(taskId,lease);var row=requestForTask(taskId);
    var source=db.queryForMap("SELECT object_key,sha256 FROM asset_references WHERE id=?",row.get("reference_id"));
    byte[] bytes=storage.get(source.get("object_key").toString());
    if(!VisionThumbnail.sha256(bytes).equals(row.get("source_sha256")))throw Values.conflict("参考原图完整性校验失败");
    var image=VisionThumbnail.normalize(bytes);
    activeLease(taskId,lease);
    var previous=Values.object(row.get("normalization_json"));
    if(!previous.isEmpty()&&!image.sha256().equals(previous.get("sha256")))throw Values.conflict("本次图像规范化来源已改变");
    db.update("UPDATE vision_requests SET normalization_json=?,updated_at=? WHERE id=?",Values.encode(image.metadata()),now(),row.get("id"));
    return image;
  }
  public String sourceHashForTask(String task){return requestForTask(task).get("source_sha256").toString();}
  /** No model text can set source/control metadata or bypass the task's normalized image hash. */
  public Map<String,Object> publish(Map<String,Object> task,Map<String,Object> result){
    var request=requestForTask(task.get("id").toString());
    if(!result.keySet().equals(RESULT_FIELDS)||!TYPE.equals(result.get("kind"))||!request.get("id").equals(result.get("requestId"))||
        !request.get("asset_version_id").equals(result.get("assetVersionId"))||!request.get("reference_id").equals(result.get("referenceId"))||
        !request.get("source_sha256").equals(result.get("sourceSha256"))||!request.get("provider_name").equals(result.get("provider"))||
        !request.get("model_name").equals(result.get("model")))throw Values.bad("视觉结果与当前请求来源或模型不一致");
    var normalization=Values.object(request.get("normalization_json"));
    if(normalization.isEmpty()||!normalization.get("sha256").equals(result.get("normalizedSha256")))throw Values.bad("视觉结果没有匹配的已授权规范化图片");
    if(!(result.get("result") instanceof Map<?,?> raw)||!raw.keySet().equals(Set.of("observations","uncertainties","limitations")))throw Values.bad("视觉结果仅允许观察、不确定项及限制三组文字");
    Map<String,Object> checked=new LinkedHashMap<>();
    checked.put("observations",texts(raw.get("observations"),1,"观察"));
    checked.put("uncertainties",texts(raw.get("uncertainties"),0,"不确定项"));
    checked.put("limitations",texts(raw.get("limitations"),1,"限制"));
    db.update("UPDATE vision_requests SET status='COMPLETED',result_json=?,error_code=NULL,updated_at=? WHERE task_id=?",Values.encode(checked),now(),task.get("id"));
    access.audit("harness","REFERENCE_VISION_COMPLETED",request.get("asset_id").toString());
    var canonical=new LinkedHashMap<>(result);canonical.put("result",checked);return canonical;
  }
  public void state(String task,String status,String error){
    db.update("UPDATE vision_requests SET status=?,error_code=?,updated_at=? WHERE task_id=?",status,error,now(),task);
  }
  public void authorizeTaskResult(Map<String,Object> task,String user){
    if(TYPE.equals(task.get("task_type")))authorizeRead(requestForTask(task.get("id").toString()),user);
  }
  public boolean mayReadTaskResult(Map<String,Object> task,String user){
    if(!TYPE.equals(task.get("task_type")))return true;
    try{authorizeTaskResult(task,user);return true;}
    catch(ResponseStatusException error){if(error.getStatusCode().value()==403||error.getStatusCode().value()==404)return false;throw error;}
  }
  @Transactional(isolation=Isolation.READ_COMMITTED)
  public Map<String,Object> apply(String id,Map<String,Object> input,String user){
    if(!input.keySet().equals(Set.of("revision","description")))throw Values.bad("人工引用只接受revision与description");
    int expected=revision(input.get("revision"));String description=text(input.get("description"),MAX_MANUAL_NOTE_CHARS,"人工引用文字");
    var initial=request(id);binding(initial.get("asset_id").toString(),initial.get("asset_version_id").toString(),initial.get("reference_id").toString(),user,true,true);
    var row=db.queryForMap("SELECT * FROM vision_requests WHERE id=? FOR UPDATE",id);
    String asset=row.get("asset_id").toString(),version=row.get("asset_version_id").toString();
    if(row.get("applied_reference_id")!=null){
      if(!description.equals(row.get("applied_description")))throw Values.conflict("该结果已人工引用，不能以不同文字重复引用");
      return Map.of("request",view(row,user),"context",contexts.bundle(asset,version,user),"referenceId",row.get("applied_reference_id"));
    }
    var task=db.queryForMap("SELECT status FROM task_runs WHERE id=?",row.get("task_id"));
    if(!"COMPLETED".equals(task.get("status"))||row.get("result_json")==null)throw Values.conflict("只有已完成且待人工核对的结果可以引用");
    var current=binding(asset,version,row.get("reference_id").toString(),user,true,false);
    requireCurrent(current,expected);
    if(expected!=((Number)row.get("context_revision")).intValue()||!row.get("source_sha256").equals(current.get("sha256")))
      throw Values.conflict("识图时的上下文或原图已改变，不能把旧结果直接加入当前上下文");
    String full="人工引用AI识图建议（非实测尺寸，非算法硬约束）\n"+description+"\n\n来源请求："+id
        +"\n模型："+row.get("provider_name")+"/"+row.get("model_name")+"\n原始参考图SHA-256："+row.get("source_sha256");
    var context=contexts.create(asset,version,expected,"NOTE","人工引用AI识图建议",full,List.of(),user);
    String reference=db.queryForObject("SELECT id FROM asset_references WHERE asset_id=? AND asset_version_id=? AND reference_kind='NOTE' AND description=? AND created_by=? AND deleted=false",String.class,asset,version,full,user);
    db.update("UPDATE vision_requests SET applied_reference_id=?,applied_description=?,applied_by=?,applied_at=?,applied_context_revision=?,updated_at=? WHERE id=?",
        reference,description,user,now(),expected+1,now(),id);
    access.audit(user,"REFERENCE_VISION_APPLIED_AS_NOTE",asset);
    return Map.of("request",view(request(id),user),"context",context,"referenceId",reference);
  }
  public boolean hasVisionNotes(Object rawReferences){
    if(!(rawReferences instanceof List<?> references))return false;
    for(Object raw:references){
      var reference=Values.object(raw);
      if("NOTE".equals(reference.get("kind"))&&reference.get("id") instanceof String id&&
          db.queryForObject("SELECT COUNT(*) FROM vision_requests WHERE applied_reference_id=?",Integer.class,id)>0)return true;
    }
    return false;
  }
  private void authorizeRead(Map<String,Object> row,String user){
    scope(row.get("asset_id").toString(),row.get("asset_version_id").toString(),user,false);
    downloads.require(row.get("project_id").toString(),"REFERENCE",user);
  }
  private Map<String,Object> scope(String asset,String version,String user,boolean write){
    var located=db.queryForList("SELECT project_id FROM assets WHERE id=? AND deleted=false",asset);
    if(located.isEmpty())throw Values.missing();String project=located.getFirst().get("project_id").toString();
    if(write)access.edit(project,user);else access.view(project,user);
    var assets=db.queryForList("SELECT * FROM assets WHERE id=? AND deleted=false"+(write?" FOR UPDATE":""),asset);
    if(assets.isEmpty())throw Values.missing();
    var versions=db.queryForList("SELECT * FROM asset_versions WHERE id=? AND asset_id=?",version,asset);
    if(versions.isEmpty())throw Values.missing();var result=new LinkedHashMap<>(assets.getFirst());
    result.put("version_id",version);result.put("version_status",versions.getFirst().get("status"));result.put("version_kind",versions.getFirst().get("kind"));result.put("analysis_json",versions.getFirst().get("analysis_json"));
    return result;
  }
  private Map<String,Object> binding(String asset,String version,String reference,String user,boolean write,boolean allowDeleted){
    var result=scope(asset,version,user,write);downloads.require(result.get("project_id").toString(),"REFERENCE",user);
    var refs=db.queryForList("SELECT * FROM asset_references WHERE id=? AND asset_id=? AND asset_version_id=? AND reference_kind='IMAGE'"+(allowDeleted?"":" AND deleted=false"),reference,asset,version);
    if(refs.isEmpty())throw Values.missing();var ref=refs.getFirst();
    result.put("reference_id",reference);result.put("reference_deleted",ref.get("deleted"));result.put("sha256",ref.get("sha256"));return result;
  }
  private void requireCurrent(Map<String,Object> binding,int expected){
    if(!binding.get("version_id").equals(binding.get("current_version_id"))||!"CANONICAL".equals(binding.get("version_kind"))||
        !"READY".equals(binding.get("version_status"))||binding.get("analysis_json")==null||Boolean.TRUE.equals(binding.get("reference_deleted")))
      throw Values.conflict("只可理解当前已分析工作版本中尚未移除的参考图片");
    if(contexts.revision(binding.get("version_id").toString())!=expected)throw Values.conflict("上下文或参考资料已改变，请重新核对");
  }
  private Map<String,Object> request(String id){
    var rows=db.queryForList("SELECT * FROM vision_requests WHERE id=?",id);if(rows.isEmpty())throw Values.missing();return rows.getFirst();
  }
  private Map<String,Object> requestForTask(String task){
    var rows=db.queryForList("SELECT * FROM vision_requests WHERE task_id=?",task);if(rows.isEmpty())throw Values.conflict("视觉任务缺少来源请求");return rows.getFirst();
  }
  private Map<String,Object> view(Map<String,Object> row,String user){
    var task=db.queryForMap("SELECT status,error_code FROM task_runs WHERE id=?",row.get("task_id"));
    Map<String,Object> result=new LinkedHashMap<>();
    for(String field:List.of("id","project_id","asset_id","asset_version_id","reference_id","task_id","idempotency_key","source_sha256","context_revision","requested_by","applied_reference_id","applied_by","applied_description","applied_context_revision"))
      result.putAll(Values.camel(java.util.Collections.singletonMap(field,row.get(field))));
    result.put("provider",row.get("provider_name"));result.put("model",row.get("model_name"));result.put("status",task.get("status"));
    result.put("errorCode",task.get("error_code")==null?row.get("error_code"):task.get("error_code"));
    result.put("normalization",row.get("normalization_json")==null?null:Values.object(row.get("normalization_json")));
    result.put("result",row.get("result_json")==null?null:Values.object(row.get("result_json")));
    for(String field:List.of("consent","created","applied"))result.put(field+"At",row.get(field+"_at") instanceof Timestamp timestamp?timestamp.toInstant().toString():null);
    boolean applicable=false;
    if("COMPLETED".equals(task.get("status"))&&row.get("applied_reference_id")==null){
      try{
        var scope=binding(row.get("asset_id").toString(),row.get("asset_version_id").toString(),row.get("reference_id").toString(),user,false,false);
        var role=access.projectRole(row.get("project_id").toString(),user);
        applicable=Set.of("OWNER","EDITOR").contains(role)&&access.isProjectActive(row.get("project_id").toString())&&row.get("source_sha256").equals(scope.get("sha256"));
        requireCurrent(scope,((Number)row.get("context_revision")).intValue());
      }catch(ResponseStatusException ignored){applicable=false;}
    }
    result.put("applicable",applicable);return result;
  }
  private static List<String> texts(Object value,int minimum,String label){
    if(!(value instanceof List<?> list)||list.size()<minimum||list.size()>6)throw Values.bad(label+"需为有界文字数组");
    return list.stream().map(item->text(item,500,label)).toList();
  }
  private static Map<String,Object> payload(String id,String project,String asset,String version,String reference,String sha,int revision,String provider,String model,Instant consent){
    Map<String,Object> payload=new LinkedHashMap<>();
    payload.put("requestId",id);payload.put("projectId",project);payload.put("assetId",asset);payload.put("assetVersionId",version);
    payload.put("referenceId",reference);payload.put("sourceSha256",sha);payload.put("contextRevision",revision);
    payload.put("provider",provider);payload.put("model",model);payload.put("consentAt",consent.toString());payload.put("evidenceSource","USER_PROVIDED_REFERENCE_IMAGE");
    return payload;
  }
  private static String text(Object value,int maximum,String label){
    if(!(value instanceof String text)||text.isBlank()||text.length()>maximum||text.chars().anyMatch(character->Character.isISOControl(character)&&character!='\n'&&character!='\r'&&character!='\t'))throw Values.bad(label+"为空、超限或包含非法控制字符");
    return text.trim();
  }
  private static int revision(Object value){
    if(!(value instanceof Integer||value instanceof Long||value instanceof java.math.BigInteger))throw Values.bad("revision必须为非负JSON整数");
    try{int result=new java.math.BigInteger(value.toString()).intValueExact();if(result<0||result==Integer.MAX_VALUE)throw new ArithmeticException();return result;}
    catch(ArithmeticException error){throw Values.bad("revision超出支持范围");}
  }
  private static Timestamp now(){return Timestamp.from(Instant.now());}
}
