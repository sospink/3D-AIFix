package com.reform.platform.asset;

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
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import com.reform.platform.auth.Access;
import com.reform.platform.common.Values;
import com.reform.platform.storage.ObjectStorageService;
import com.reform.platform.template.RepairTemplateService;
import com.reform.platform.project.DownloadPolicyService;

@Service
public class WorkflowService {
  private final JdbcTemplate db;private final Access access;private final ObjectStorageService storage;private final boolean harnessEnabled;
  private final VersionContextService contexts;
  private final RepairTemplateService templates;
  private final DownloadPolicyService downloads;
  public WorkflowService(JdbcTemplate db,Access access,ObjectStorageService storage,VersionContextService contexts,RepairTemplateService templates,DownloadPolicyService downloads,@Value("${app.harness-enabled:false}") boolean harnessEnabled){
    this.db=db;this.access=access;this.storage=storage;this.contexts=contexts;this.templates=templates;this.downloads=downloads;this.harnessEnabled=harnessEnabled;
  }
  public Map<String,Object> asset(String id,String user){
    var rows=db.queryForList("SELECT * FROM assets WHERE id=? AND deleted=false",id);
    if(rows.isEmpty())throw Values.missing();var result=Values.camel(rows.getFirst());access.view(result.get("projectId").toString(),user);return result;
  }
  public Map<String,Object> list(String projectId,String q,int page,int size,String user){
    access.view(projectId,user);Values.page(page);Values.size(size);
    String filter="project_id=? AND deleted=false AND name LIKE ? ESCAPE '!'";
    Long total=db.queryForObject("SELECT COUNT(*) FROM assets WHERE "+filter,Long.class,projectId,Values.like(q));
    var rows=db.queryForList("SELECT * FROM assets WHERE "+filter+" ORDER BY created_at DESC,id LIMIT ? OFFSET ?",projectId,Values.like(q),size,(page-1)*size);
    return Values.page(Values.camelList(rows),total,page,size);
  }
  @Transactional(isolation=Isolation.READ_COMMITTED) public Map<String,Object> upload(String projectId,String name,String units,String upAxis,MultipartFile file,String user){
    access.lockProject(projectId);access.edit(projectId,user);validateUnits(units,upAxis);
    if(name==null||name.isBlank()||name.length()>160)throw Values.bad("资产名称不能为空且最多160字");
    ModelFiles.FileData data=ModelFiles.read(file,Set.of("obj","stl","glb","ply"));
    if(data.format().equals("glb")){units="m";upAxis="Y";}
    String assetId=id(),versionId=id();
    db.update("INSERT INTO assets(id,project_id,name,units,up_axis,status,current_version_id,created_by,created_at,updated_at) VALUES(?,?,?,?,?,'ANALYZING',?,?,?,?)",assetId,projectId,name.trim(),units,upAxis,versionId,user,now(),now());
    db.update("INSERT INTO asset_versions(id,asset_id,kind,status,source_units,source_up_axis,created_at) VALUES(?,?,'SOURCE','ANALYZING',?,?,?)",versionId,assetId,units,upAxis,now());
    saveFile(assetId,versionId,null,null,"source",data,true);
    String taskId=queue("ANALYZE_MODEL",user,projectId,assetId,versionId,null,inputPayload(versionId));
    access.audit(user,"ASSET_UPLOADED",assetId);
    var result=detail(assetId,user);result.put("taskId",taskId);return result;
  }
  @Transactional(isolation=Isolation.READ_COMMITTED) public Map<String,Object> uploadVersion(String assetId,String units,String upAxis,MultipartFile file,String user){
    var asset=lockAsset(assetId,user);access.edit(asset.get("projectId").toString(),user);validateUnits(units,upAxis);
    if(activeTask(assetId))throw Values.conflict("资产仍有运行中的任务");
    ModelFiles.FileData data=ModelFiles.read(file,Set.of("obj","stl","glb","ply"));String version=id();
    if(data.format().equals("glb")){units="m";upAxis="Y";}
    db.update("INSERT INTO asset_versions(id,asset_id,kind,status,source_units,source_up_axis,created_at) VALUES(?,?,'SOURCE','ANALYZING',?,?,?)",version,assetId,units,upAxis,now());
    saveFile(assetId,version,null,null,"source",data,true);
    db.update("UPDATE assets SET current_version_id=?,units=?,up_axis=?,status='ANALYZING',updated_at=? WHERE id=?",version,units,upAxis,now(),assetId);
    db.update("UPDATE repair_plans SET status='STALE' WHERE asset_id=? AND status IN ('GENERATING','DRAFT')",assetId);
    String task=queue("ANALYZE_MODEL",user,asset.get("projectId").toString(),assetId,version,null,inputPayload(version));
    access.audit(user,"ASSET_VERSION_UPLOADED",assetId);return Map.of("id",version,"taskId",task,"status","ANALYZING");
  }
  @Transactional(isolation=Isolation.READ_COMMITTED) public Map<String,Object> rename(String assetId,String name,String user){
    var asset=asset(assetId,user);access.edit(asset.get("projectId").toString(),user);
    if(name==null||name.isBlank()||name.length()>160)throw Values.bad("资产名称不能为空且最多160字");
    db.update("UPDATE assets SET name=?,updated_at=? WHERE id=?",name.trim(),now(),assetId);access.audit(user,"ASSET_RENAMED",assetId);return detail(assetId,user);
  }
  @Transactional(isolation=Isolation.READ_COMMITTED) public void deleteAsset(String assetId,String user){
    var asset=lockAsset(assetId,user);access.own(asset.get("projectId").toString(),user);access.requireActiveProject(asset.get("projectId").toString());
    if(activeTask(assetId))throw Values.conflict("仍有运行中的任务，不能删除");
    if(db.queryForObject("SELECT COUNT(*) FROM archives WHERE asset_id=?",Integer.class,assetId)>0)throw Values.conflict("已归档资产不能删除");
    db.update("UPDATE assets SET deleted=true,updated_at=? WHERE id=?",now(),assetId);access.audit(user,"ASSET_DELETED",assetId);
  }
  public Map<String,Object> detail(String assetId,String user){
    var result=asset(assetId,user);
    result.put("geometryOnly",true);result.put("texturesPreserved",false);
    result.put("versions",db.queryForList("SELECT * FROM asset_versions WHERE asset_id=? ORDER BY created_at,id",assetId).stream().map(this::version).toList());
    result.put("plans",db.queryForList("SELECT * FROM repair_plans WHERE asset_id=? ORDER BY created_at DESC",assetId).stream().map(this::planRow).toList());
    result.put("tasks",Values.camelList(db.queryForList("SELECT id,task_type,status,attempt,error_code,input_version_id,plan_id,created_at,updated_at FROM task_runs WHERE asset_id=? ORDER BY created_at DESC",assetId)));
    result.put("decisions",Values.camelList(db.queryForList("SELECT id,asset_id,version_id AS candidate_version_id,decision_name AS decision,note,decided_by,created_at FROM review_decisions WHERE asset_id=? ORDER BY created_at DESC",assetId)));
    return result;
  }
  public Map<String,Object> version(Map<String,Object> row){
    var result=Values.camel(row);
    result.put("analysis",row.get("analysis_json")==null?null:Values.object(row.get("analysis_json")));
    result.put("quality",row.get("quality_json")==null?null:Values.object(row.get("quality_json")));
    result.remove("analysisJson");result.remove("qualityJson");
    result.put("files",db.queryForList("SELECT * FROM asset_files WHERE version_id=? AND published=true ORDER BY created_at",row.get("id")).stream().map(this::fileRow).toList());
    result.put("contextRevision",contexts.revision(row.get("id").toString()));return result;
  }
  public Map<String,Object> fileRow(Map<String,Object> row){
    Map<String,Object> result=new LinkedHashMap<>();
    for(String key:List.of("id","asset_id","version_id","byte_size","sha256","created_at"))result.putAll(Values.camel(Map.of(key,row.get(key))));
    result.put("role",row.get("file_role"));result.put("name",row.get("original_name"));result.put("format",row.get("format_name"));result.put("contentUrl","/api/v1/files/"+row.get("id")+"/content");return result;
  }
  public record Download(String name,String format,byte[] bytes){}
  public Download download(String fileId,String user){
    var rows=db.queryForList("SELECT * FROM asset_files WHERE id=? AND published=true",fileId);
    if(rows.isEmpty())throw Values.missing();var row=rows.getFirst();asset(row.get("asset_id").toString(),user);
    downloads.requireFile(fileId,user);
    byte[] bytes=storage.get(row.get("object_key").toString());
    downloads.requireFile(fileId,user);
    return new Download(row.get("original_name").toString(),row.get("format_name").toString(),bytes);
  }
  @Transactional(isolation=Isolation.READ_COMMITTED) public Map<String,Object> analyze(String assetId,String user){
    var asset=lockAsset(assetId,user);access.edit(asset.get("projectId").toString(),user);
    if(activeTask(assetId))throw Values.conflict("资产仍有运行中的任务");
    String input=asset.get("currentVersionId").toString();
    db.update("UPDATE assets SET status='ANALYZING',updated_at=? WHERE id=?",now(),assetId);
    String task=queue("ANALYZE_MODEL",user,asset.get("projectId").toString(),assetId,input,null,inputPayload(input));return job(task);
  }
  @Transactional(isolation=Isolation.READ_COMMITTED) public Map<String,Object> createPlan(String assetId,String goal,String user){
    return createPlan(assetId,goal,null,null,user);
  }
  @Transactional(isolation=Isolation.READ_COMMITTED) public Map<String,Object> createPlan(String assetId,String goal,String templateId,Object templateRevision,String user){
    if(!harnessEnabled)throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"Harness尚未启用");
    var asset=lockAsset(assetId,user);access.edit(asset.get("projectId").toString(),user);
    if(goal==null||goal.isBlank()||goal.length()>2000)throw Values.bad("修复目标不能为空且最多2000字");
    String version=asset.get("currentVersionId").toString();var v=versionRow(version);
    if(!"READY".equals(v.get("status"))||v.get("analysis_json")==null)throw Values.conflict("当前版本尚无已完成的真实分析");
    if(activeTask(assetId))throw Values.conflict("资产仍有运行中的任务");
    String planId=id();Map<String,Object> analysis=Values.object(v.get("analysis_json"));
    var contextSnapshot=contexts.snapshot(version);
    var templateSnapshot=templates.snapshotForPlan(asset.get("projectId").toString(),templateId,templateRevision,user);
    Map<String,Object> payload=new LinkedHashMap<>();payload.put("projectId",asset.get("projectId"));payload.put("assetVersionId",version);payload.put("goal",goal);payload.put("analysis",compactAnalysis(analysis));payload.put("analysisSummary","服务端网格分析："+summary(analysis));payload.put("evidenceSource","MESH_ANALYSIS");
    payload.put("contextRevision",contextSnapshot.get("revision"));payload.put("selectionContext",contextSnapshot.get("selectionContext"));payload.put("references",contextSnapshot.get("references"));
    if(templateSnapshot!=null)payload.put("templateSnapshot",templateSnapshot);
    String task=queue("AGENT_PLAN",user,asset.get("projectId").toString(),assetId,version,planId,payload);
    db.update("INSERT INTO repair_plans(id,asset_id,input_version_id,task_id,goal,status,created_by,created_at,context_revision,selection_context_json,references_snapshot_json,template_snapshot_json) VALUES(?,?,?,?,?,'GENERATING',?,?,?,?,?,?)",planId,assetId,version,task,goal,user,now(),contextSnapshot.get("revision"),Values.encode(contextSnapshot.get("selectionContext")),Values.encode(contextSnapshot.get("references")),templateSnapshot==null?null:Values.encode(templateSnapshot));
    access.audit(user,"PLAN_REQUESTED",planId);Map<String,Object> result=new LinkedHashMap<>();result.put("id",planId);result.put("planId",planId);result.put("taskId",task);result.put("status","GENERATING");return result;
  }
  public Map<String,Object> plan(String id,String user){
    var rows=db.queryForList("SELECT * FROM repair_plans WHERE id=?",id);if(rows.isEmpty())throw Values.missing();
    asset(rows.getFirst().get("asset_id").toString(),user);return planRow(rows.getFirst());
  }
  private Map<String,Object> planRow(Map<String,Object> row){
    var result=Values.camel(row);result.put("assetVersionId",row.get("input_version_id"));result.put("draft",row.get("draft_json")==null?null:Values.object(row.get("draft_json")));result.remove("draftJson");
    if(row.get("task_id")!=null){var jobs=db.queryForList("SELECT status,error_code FROM task_runs WHERE id=?",row.get("task_id"));if(!jobs.isEmpty()){result.put("taskStatus",jobs.getFirst().get("status"));result.put("errorCode",jobs.getFirst().get("error_code"));}}
    var repairs=db.queryForList("SELECT id FROM task_runs WHERE plan_id=? AND task_type='REPAIR_MODEL' ORDER BY created_at DESC",row.get("id"));result.put("repairTaskId",repairs.isEmpty()?null:repairs.getFirst().get("id"));
    result.put("approvedParameters",row.get("approved_parameters_json")==null?null:Values.object(row.get("approved_parameters_json")));result.remove("approvedParametersJson");
    result.put("templateSnapshot",row.get("template_snapshot_json")==null?null:Values.object(row.get("template_snapshot_json")));result.remove("templateSnapshotJson");
    result.remove("selectionContextJson");result.remove("referencesSnapshotJson");result.put("contextSnapshot",VersionContextService.fromPlan(row));return result;
  }
  @Transactional(isolation=Isolation.READ_COMMITTED) public Map<String,Object> approve(String planId,boolean confirmed,Map<String,Object> parameters,String user){
    var initial=db.queryForList("SELECT asset_id FROM repair_plans WHERE id=?",planId);if(initial.isEmpty())throw Values.missing();
    var asset=lockAsset(initial.getFirst().get("asset_id").toString(),user);access.edit(asset.get("projectId").toString(),user);
    var plans=db.queryForList("SELECT * FROM repair_plans WHERE id=? FOR UPDATE",planId);if(plans.isEmpty())throw Values.missing();var p=plans.getFirst();
    if(!confirmed)throw Values.bad("执行前必须确认适用假设");
    if(!p.get("input_version_id").equals(asset.get("currentVersionId")))throw Values.conflict("输入版本已变更，必须重新规划");
    Map<String,Object> draft=Values.object(p.get("draft_json"));
    Map<String,Object> chosen=parameters==null?Values.object(draft.get("parameters")):parameters;
    validateParameters(draft,chosen,Values.object(versionRow(p.get("input_version_id").toString()).get("analysis_json")));
    if(p.get("status").equals("APPROVED")){
      if(!Values.encode(chosen).equals(Values.encode(Values.object(p.get("approved_parameters_json")))))throw Values.conflict("已批准方案参数不可更改");
      var tasks=db.queryForList("SELECT id,status FROM task_runs WHERE plan_id=? AND task_type='REPAIR_MODEL' ORDER BY created_at DESC",planId);
      if(!tasks.isEmpty())return Values.camel(tasks.getFirst());throw Values.conflict("已批准方案缺少执行记录");
    }
    if(!p.get("status").equals("DRAFT"))throw Values.conflict("方案还未生成或已失效");
    int revision=p.get("context_revision")==null?0:((Number)p.get("context_revision")).intValue();
    if(contexts.revision(p.get("input_version_id").toString())!=revision)throw Values.conflict("选区或参考资料已改变，请重新规划");
    var contextSnapshot=VersionContextService.fromPlan(p);
    if(contextSnapshot==null)throw Values.conflict("历史方案未记录上下文快照，请重新规划");
    VersionContextService.validateTarget(contextSnapshot,chosen,Values.object(versionRow(p.get("input_version_id").toString()).get("analysis_json")));
    if(activeTask(asset.get("id").toString()))throw Values.conflict("资产仍有运行中的任务");
    Map<String,Object> payload=inputPayload(p.get("input_version_id").toString());payload.put("planId",planId);payload.put("strategy",draft.get("strategy"));payload.put("parameters",chosen);payload.put("assumptionsConfirmed",true);
    payload.put("contextRevision",contextSnapshot.get("revision"));payload.put("selectionContext",contextSnapshot.get("selectionContext"));payload.put("references",contextSnapshot.get("references"));
    if(p.get("template_snapshot_json")!=null)payload.put("templateSnapshot",Values.object(p.get("template_snapshot_json")));
    String task=queue("REPAIR_MODEL",user,asset.get("projectId").toString(),asset.get("id").toString(),p.get("input_version_id").toString(),planId,payload);
    db.update("UPDATE repair_plans SET status='APPROVED',approved_parameters_json=?,approved_by=?,approved_at=? WHERE id=?",Values.encode(chosen),user,now(),planId);
    db.update("UPDATE assets SET status='REPAIRING',updated_at=? WHERE id=?",now(),asset.get("id"));
    access.audit(user,"PLAN_APPROVED_AND_SUBMITTED",planId);return job(task);
  }
  private void validateParameters(Map<String,Object> draft,Map<String,Object> parameters,Map<String,Object> analysis){
    if(analysis.get("automaticRepairBlockers") instanceof List<?> blockers&&!blockers.isEmpty())
      throw Values.conflict("当前网格存在阻止自动修复的结构问题，请查看分析诊断并先处理输入");
    if(analysis.get("diagnostics") instanceof List<?> diagnostics&&diagnostics.stream().anyMatch(raw->
        raw instanceof Map<?,?> item&&Boolean.TRUE.equals(item.get("blocksAutomaticRepair"))))
      throw Values.conflict("当前网格未通过自动修复输入检查，请先处理分析诊断");
    String strategy=String.valueOf(draft.get("strategy"));
    if(!Set.of("planar_patch_v1","cylindrical_patch_v1","mirror_patch_v1").contains(strategy))throw Values.conflict("该方案需人工评审，不能自动执行");
    boolean mirror=strategy.equals("mirror_patch_v1");
    Object eligibleStrategies=analysis.get(mirror?"conditionalStrategies":"supportedStrategies");
    if(!(eligibleStrategies instanceof List<?> supported)||!supported.contains(strategy))throw Values.conflict(mirror?"当前分析不满足镜像条件候选的拓扑前提":"当前实算分析不支持此方法");
    if(!Boolean.TRUE.equals(draft.get("requiresHumanConfirmation"))||Boolean.TRUE.equals(draft.get("usesGPU")))throw Values.bad("方案不满足受控执行约束");
    if(parameters.keySet().stream().anyMatch(key->!Set.of("boundaryLoopId","symmetryPlane").contains(key)))throw Values.bad("存在不支持的算法参数");
    List<?> loops=analysis.get("boundaryLoops") instanceof List<?> list?list:List.of();
    Map<String,Object> selectedLoop=null;
    if(parameters.containsKey("boundaryLoopId")){
      if(!(parameters.get("boundaryLoopId") instanceof String loopId)||loopId.isBlank())throw Values.bad("boundaryLoopId必须为有效边界ID");
      for(Object item:loops)if(item instanceof Map<?,?> map&&loopId.equals(map.get("id")))selectedLoop=Values.object(map);
      if(selectedLoop==null)throw Values.bad("边界不属于当前分析");
    }else if(loops.size()>1&&!mirror)throw Values.bad("存在多个边界，请明确选择boundaryLoopId");
    else if(loops.size()==1)selectedLoop=Values.object(loops.getFirst());
    if(!mirror&&selectedLoop!=null&&selectedLoop.get("methodEligibility") instanceof Map<?,?> eligibility){
      Object fit=eligibility.get(strategy);
      if(!(fit instanceof Map<?,?> checked)||!Boolean.TRUE.equals(checked.get("eligible")))throw Values.conflict("所选边界未通过该方法的实算拟合前提");
    }
    if(mirror){
      if(loops.size()!=1)throw Values.bad("镜像条件候选必须来自单个简单边界，不能自动封闭其他开口");
      Map<String,Object> plane=Values.object(parameters.get("symmetryPlane"));
      if(!"user_confirmed".equals(plane.get("source"))||!(plane.get("normal") instanceof List<?> normal)||normal.size()!=3||normal.stream().anyMatch(n->!(n instanceof Number number)||!Double.isFinite(number.doubleValue()))||!(plane.get("offsetMm") instanceof Number offset)||!Double.isFinite(offset.doubleValue()))throw Values.bad("镜像方法必须确认有效对称面");
      double length=((List<?>)plane.get("normal")).stream().mapToDouble(n->Math.pow(((Number)n).doubleValue(),2)).sum();if(length<1e-12)throw Values.bad("对称面法向量不能为零");
    }
  }
  public Map<String,Object> requireLease(String taskId,String leaseToken,Set<String> types){
    var rows=db.queryForList("SELECT * FROM task_runs WHERE id=? AND lease_token=? AND status='RUNNING' AND lease_until>? FOR UPDATE",taskId,leaseToken,now());
    if(rows.isEmpty()||!types.contains(rows.getFirst().get("task_type").toString()))throw Values.conflict("任务租约已失效、已取消或任务类型不匹配");return rows.getFirst();
  }
  @Transactional(isolation=Isolation.READ_COMMITTED) public Download taskInput(String taskId,String lease){
    var task=requireLease(taskId,lease,Set.of("ANALYZE_MODEL","REPAIR_MODEL"));var payload=Values.object(task.get("payload"));
    var rows=db.queryForList("SELECT * FROM asset_files WHERE id=? AND version_id=? AND published=true",payload.get("inputFileId"),task.get("input_version_id"));
    if(rows.isEmpty())throw Values.conflict("输入版本文件不可用");var file=rows.getFirst();
    return new Download(file.get("original_name").toString(),file.get("format_name").toString(),storage.get(file.get("object_key").toString()));
  }
  @Transactional(isolation=Isolation.READ_COMMITTED) public Map<String,Object> artifact(String taskId,String lease,String role,MultipartFile file){
    var task=requireLease(taskId,lease,Set.of("ANALYZE_MODEL","REPAIR_MODEL"));
    if(!Set.of("canonical","preview","candidate","patch","report").contains(role))throw Values.bad("不支持的产物角色");
    if(task.get("task_type").equals("ANALYZE_MODEL")&&!Set.of("canonical","preview","report").contains(role))throw Values.bad("分析任务不能发布候选");
    if(task.get("task_type").equals("REPAIR_MODEL")&&!Set.of("candidate","patch","preview","report").contains(role))throw Values.bad("修复任务不能替换规范化输入");
    if(db.queryForObject("SELECT COUNT(*) FROM asset_files WHERE task_id=? AND lease_token=? AND file_role=?",Integer.class,taskId,lease,role)>0)throw Values.conflict("该任务尝试已上传此产物");
    var data=ModelFiles.read(file,Set.of(role.equals("preview")?"glb":role.equals("report")?"json":"obj"));
    String fileId=saveFile(task.get("asset_id").toString(),null,taskId,lease,role,data,false);return Map.of("fileId",fileId);
  }
  /** Called inside TaskService's completion transaction after lease verification. */
  public void publish(Map<String,Object> task,String lease,Map<String,Object> result){
    String type=task.get("task_type").toString();
    if(type.equals("AGENT_PLAN")){
      if(task.get("plan_id")!=null){
        db.queryForList("SELECT id FROM assets WHERE id=? FOR UPDATE",task.get("asset_id"));
        var plans=db.queryForList("SELECT * FROM repair_plans WHERE id=? FOR UPDATE",task.get("plan_id"));
        if(plans.isEmpty())throw Values.conflict("规划记录已不存在");
        var plan=plans.getFirst();int revision=plan.get("context_revision")==null?0:((Number)plan.get("context_revision")).intValue();
        boolean current=contexts.revision(plan.get("input_version_id").toString())==revision&&"GENERATING".equals(plan.get("status"));
        db.update("UPDATE repair_plans SET draft_json=?,status=? WHERE id=? AND status IN ('GENERATING','STALE')",Values.encode(result.get("draft")),current?"DRAFT":"STALE",task.get("plan_id"));
        access.audit("harness","PLAN_DRAFT_CREATED",task.get("plan_id").toString());
      }return;
    }
    if(!Set.of("ANALYZE_MODEL","REPAIR_MODEL").contains(type))return;
    if(!task.get("input_version_id").equals(result.get("assetVersionId")))throw Values.bad("结果与任务输入版本不一致");
    if(!String.valueOf(result.get("kind")).equals(type.equals("ANALYZE_MODEL")?"MESH_ANALYSIS":"MESH_REPAIR"))throw Values.bad("结果类型不一致");
    var artifacts=Values.object(result.get("artifacts"));Set<String> required=type.equals("ANALYZE_MODEL")?Set.of("canonical","preview","report"):Set.of("candidate","patch","preview","report");
    if(!artifacts.keySet().containsAll(required)||artifacts.keySet().stream().anyMatch(role->!required.contains(role)))throw Values.bad("产物清单不完整或含未知角色");
    for(var artifact:artifacts.entrySet()){
      int count=db.queryForObject("SELECT COUNT(*) FROM asset_files WHERE id=? AND task_id=? AND lease_token=? AND file_role=? AND published=false",Integer.class,artifact.getValue(),task.get("id"),lease,artifact.getKey());
      if(count!=1)throw Values.bad("产物不属于当前任务租约");
    }
    Object analysis=type.equals("ANALYZE_MODEL")?result.get("analysis"):null;
    Object quality=type.equals("REPAIR_MODEL")?result.get("quality"):null;
    if(type.equals("ANALYZE_MODEL")&&!(analysis instanceof Map<?,?>)||type.equals("REPAIR_MODEL")&&!(quality instanceof Map<?,?>))throw Values.bad("缺少真实分析或质量报告");
    if(analysis instanceof Map<?,?> rawAnalysis){
      if(!"MESH_ANALYSIS".equals(rawAnalysis.get("kind"))||!"mm".equals(rawAnalysis.get("units"))||!"Y".equals(rawAnalysis.get("upAxis"))||
          !(rawAnalysis.get("vertexCount") instanceof Number vertices)||vertices.intValue()<3||
          !(rawAnalysis.get("faceCount") instanceof Number faces)||faces.intValue()<1)throw Values.bad("网格分析缺少有效的规范化几何字段");
      if(rawAnalysis.get("assetVersionId")!=null&&!task.get("input_version_id").equals(rawAnalysis.get("assetVersionId")))throw Values.bad("分析上下文版本不一致");
    }
    var a=db.queryForList("SELECT * FROM assets WHERE id=? AND deleted=false FOR UPDATE",task.get("asset_id"));if(a.isEmpty())throw Values.conflict("资产已不存在");
    if(!task.get("input_version_id").equals(a.getFirst().get("current_version_id")))throw Values.conflict("输入版本已过期，不发布旧结果");
    String version=id(),kind=type.equals("ANALYZE_MODEL")?"CANONICAL":"CANDIDATE";
    if(analysis instanceof Map<?,?>){var normalized=Values.object(analysis);normalized.put("sourceAssetVersionId",task.get("input_version_id"));normalized.put("assetVersionId",version);analysis=normalized;}
    db.update("INSERT INTO asset_versions(id,asset_id,kind,source_version_id,task_id,status,source_units,source_up_axis,analysis_json,quality_json,created_at) VALUES(?,?,?,?,?,'READY','mm','Y',?,?,?)",version,task.get("asset_id"),kind,task.get("input_version_id"),task.get("id"),analysis==null?null:Values.encode(analysis),quality==null?null:Values.encode(quality),now());
    db.update("UPDATE asset_files SET published=true,version_id=?,lease_token=NULL WHERE task_id=? AND lease_token=?",version,task.get("id"),lease);
    db.update("UPDATE asset_versions SET status='READY' WHERE id=?",task.get("input_version_id"));
    if(type.equals("ANALYZE_MODEL")){
      db.update("UPDATE assets SET current_version_id=?,status='READY',updated_at=? WHERE id=?",version,now(),task.get("asset_id"));
      db.update("UPDATE repair_plans SET status='STALE' WHERE asset_id=? AND input_version_id<>? AND status IN ('GENERATING','DRAFT')",task.get("asset_id"),version);
    }
    else db.update("UPDATE assets SET status='AWAITING_REVIEW',updated_at=? WHERE id=?",now(),task.get("asset_id"));
    result.put("outputVersionId",version);
  }
  public void failed(Map<String,Object> task,String state){
    if(task.get("asset_id")==null)return;
    if(task.get("plan_id")!=null&&task.get("task_type").equals("AGENT_PLAN"))db.update("UPDATE repair_plans SET status=? WHERE id=? AND status='GENERATING'",state,task.get("plan_id"));
    if(task.get("task_type").equals("ANALYZE_MODEL"))db.update("UPDATE asset_versions SET status=? WHERE id=? AND analysis_json IS NULL",state,task.get("input_version_id"));
    if(Set.of("ANALYZE_MODEL","REPAIR_MODEL").contains(task.get("task_type")))db.update("UPDATE assets SET status=?,updated_at=? WHERE id=? AND current_version_id=?",state,now(),task.get("asset_id"),task.get("input_version_id"));
  }
  @Transactional(isolation=Isolation.READ_COMMITTED) public Map<String,Object> decide(String assetId,String versionId,String decision,String note,String user){
    var asset=lockAsset(assetId,user);access.review(asset.get("projectId").toString(),user);
    if(!Set.of("ADOPT","REJECT").contains(decision))throw Values.bad("未知评审决定");
    if(note==null||note.isBlank()||note.length()>2000)throw Values.bad("评审意见不能为空且最多2000字");
    var version=versionRow(versionId);
    if(!version.get("asset_id").equals(assetId)||!version.get("kind").equals("CANDIDATE"))throw Values.bad("评审版本不是本资产候选");
    if(!version.get("source_version_id").equals(asset.get("currentVersionId")))throw Values.conflict("候选输入版本已过期");
    if(!version.get("status").equals("READY"))throw Values.conflict("候选已处理");
    Map<String,Object> quality=Values.object(version.get("quality_json"));
    if(decision.equals("ADOPT")){
      if(!Boolean.TRUE.equals(quality.get("requiresHumanReview"))||!Boolean.FALSE.equals(quality.get("hasGroundTruth"))||
          !Boolean.TRUE.equals(quality.get("checksPassed"))||!Boolean.TRUE.equals(quality.get("observedFacesPreserved"))||
          !(quality.get("observedVerticesMaxDeltaMm") instanceof Number delta)||delta.doubleValue()!=0||
          !(quality.get("patchFaceCount") instanceof Number faces)||faces.intValue()<1)throw Values.conflict("候选未通过保留区域和补片基本检查");
      Object rawChecks=quality.get("checks");
      if(!(rawChecks instanceof List<?> checks)||Set.of("observed_geometry_preserved","boundary_reduced","nonmanifold_and_winding").stream().anyMatch(required->checks.stream().noneMatch(check->check instanceof Map<?,?> map&&required.equals(map.get("id"))&&"PASS".equals(map.get("status")))))throw Values.conflict("候选关键质量检查未通过");
    }
    String id=id();
    db.update("INSERT INTO review_decisions(id,asset_id,version_id,decision_name,note,decided_by,created_at) VALUES(?,?,?,?,?,?,?)",id,assetId,versionId,decision,note,user,now());
    db.update("UPDATE asset_versions SET status=? WHERE id=?",decision.equals("ADOPT")?"ADOPTED":"REJECTED",versionId);
    String archiveId="";
    if(decision.equals("ADOPT")){
      db.update("UPDATE assets SET adopted_version_id=?,status='ARCHIVED',updated_at=? WHERE id=?",versionId,now(),assetId);
      archiveId=id();Map<String,Object> manifest=new LinkedHashMap<>();
      asset.put("status","ARCHIVED");asset.put("adoptedVersionId",versionId);version.put("status","ADOPTED");
      manifest.put("schemaVersion",1);manifest.put("asset",asset);manifest.put("candidate",version(version));manifest.put("decision",Map.of("id",id,"decision",decision,"note",note,"decidedBy",user));
      var task=db.queryForList("SELECT * FROM task_runs WHERE id=?",version.get("task_id"));
      if(!task.isEmpty()){
        var raw=task.getFirst();manifest.put("execution",executionSnapshot(raw));
        if(raw.get("plan_id")!=null){
          var approvedPlan=plan(raw.get("plan_id").toString(),user);manifest.put("plan",approvedPlan);manifest.put("contextSnapshot",approvedPlan.get("contextSnapshot"));manifest.put("templateSnapshot",approvedPlan.get("templateSnapshot"));
          var planning=db.queryForList("SELECT * FROM task_runs WHERE id=?",approvedPlan.get("taskId"));
          if(!planning.isEmpty())manifest.put("planningExecution",executionSnapshot(planning.getFirst()));
        }
      }
      manifest.put("input",version(versionRow(version.get("source_version_id").toString())));
      List<Map<String,Object>> ancestry=new ArrayList<>();Map<String,Object> ancestor=versionRow(version.get("source_version_id").toString());
      for(int depth=0;depth<64;depth++){
        var lineage=version(ancestor);lineage.remove("analysis");lineage.remove("quality");ancestry.add(lineage);
        if(ancestor.get("kind").equals("SOURCE")){manifest.put("source",version(ancestor));break;}
        if(ancestor.get("source_version_id")==null)throw Values.conflict("版本缺少原始来源");ancestor=versionRow(ancestor.get("source_version_id").toString());
      }
      if(!manifest.containsKey("source"))throw Values.conflict("版本来源链过长");
      manifest.put("ancestry",ancestry);
      manifest.put("archivedAt",Instant.now().toString());
      db.update("INSERT INTO archives(id,asset_id,project_id,version_id,decision_id,manifest_json,created_by,created_at) VALUES(?,?,?,?,?,?,?,?)",archiveId,assetId,asset.get("projectId"),versionId,id,Values.encode(manifest),user,now());
    }else db.update("UPDATE assets SET status='READY',updated_at=? WHERE id=?",now(),assetId);
    access.audit(user,"CANDIDATE_"+decision,versionId);return Map.of("id",id,"decision",decision,"archiveId",archiveId);
  }
  public Map<String,Object> archives(String projectId,String q,int page,int size,String user){
    access.view(projectId,user);Values.page(page);Values.size(size);
    String filter="r.project_id=? AND a.name LIKE ? ESCAPE '!'";
    Long total=db.queryForObject("SELECT COUNT(*) FROM archives r JOIN assets a ON a.id=r.asset_id WHERE "+filter,Long.class,projectId,Values.like(q));
    var rows=db.queryForList("SELECT r.id,r.asset_id,r.project_id,r.version_id,r.created_by,r.created_at,a.name AS asset_name FROM archives r JOIN assets a ON a.id=r.asset_id WHERE "+filter+" ORDER BY r.created_at DESC LIMIT ? OFFSET ?",projectId,Values.like(q),size,(page-1)*size);
    return Values.page(Values.camelList(rows),total,page,size);
  }
  public Map<String,Object> archive(String id,String user){
    var rows=db.queryForList("SELECT * FROM archives WHERE id=?",id);if(rows.isEmpty())throw Values.missing();
    access.view(rows.getFirst().get("project_id").toString(),user);
    downloads.require(rows.getFirst().get("project_id").toString(),"ARCHIVE",user);
    var result=Values.camel(rows.getFirst());result.put("manifest",Values.object(rows.getFirst().get("manifest_json")));result.remove("manifestJson");return result;
  }
  private Map<String,Object> lockAsset(String id,String user){
    var located=db.queryForList("SELECT project_id FROM assets WHERE id=? AND deleted=false",id);
    if(located.isEmpty())throw Values.missing();
    String project=located.getFirst().get("project_id").toString();
    access.lockProject(project);access.view(project,user);
    var rows=db.queryForList("SELECT * FROM assets WHERE id=? AND deleted=false FOR UPDATE",id);
    if(rows.isEmpty())throw Values.missing();
    return Values.camel(rows.getFirst());
  }
  private Map<String,Object> versionRow(String id){var rows=db.queryForList("SELECT * FROM asset_versions WHERE id=?",id);if(rows.isEmpty())throw Values.missing();return rows.getFirst();}
  private Map<String,Object> inputPayload(String versionId){
    var version=versionRow(versionId);var a=db.queryForMap("SELECT * FROM assets WHERE id=?",version.get("asset_id"));
    var files=db.queryForList("SELECT id,format_name FROM asset_files WHERE version_id=? AND published=true AND file_role IN ('source','canonical') ORDER BY created_at",versionId);
    if(files.isEmpty())throw Values.conflict("版本缺少可执行输入");var file=files.getFirst();
    Map<String,Object> payload=new LinkedHashMap<>();payload.put("assetVersionId",versionId);payload.put("inputFileId",file.get("id"));payload.put("inputFormat",file.get("format_name"));
    boolean normalized=version.get("kind").equals("CANONICAL");
    payload.put("units",normalized?"mm":version.get("source_units")==null?a.get("units"):version.get("source_units"));payload.put("upAxis",normalized?"Y":version.get("source_up_axis")==null?a.get("up_axis"):version.get("source_up_axis"));return payload;
  }
  private boolean activeTask(String assetId){return db.queryForObject("SELECT COUNT(*) FROM task_runs WHERE asset_id=? AND status IN ('QUEUED','RUNNING','CANCEL_REQUESTED')",Integer.class,assetId)>0;}
  private String saveFile(String asset,String version,String task,String lease,String role,ModelFiles.FileData data,boolean published){
    String id=id(),key=(published?"source/":"tasks/")+asset+"/"+id+"."+data.format();
    try{storage.put(key,data.bytes(),"application/octet-stream");}
    catch(Exception error){throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"对象存储写入失败");}
    if(TransactionSynchronizationManager.isSynchronizationActive())TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization(){public void afterCompletion(int status){if(status==STATUS_ROLLED_BACK){try{storage.delete(key);}catch(Exception ignored){/* Retain failure for object retention cleanup. */}}}});
    db.update("INSERT INTO asset_files(id,asset_id,version_id,task_id,lease_token,file_role,original_name,format_name,byte_size,sha256,object_key,published,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",id,asset,version,task,lease,role,data.name(),data.format(),data.bytes().length,data.sha256(),key,published,now());return id;
  }
  private String queue(String type,String user,String project,String asset,String version,String plan,Map<String,Object> payload){
    String encoded=Values.encode(payload);if(encoded.length()>2*1024*1024)throw Values.bad("任务上下文超过2MiB");
    String id=id();db.update("INSERT INTO task_runs(id,owner_username,task_type,payload,status,max_attempts,project_id,asset_id,input_version_id,plan_id,created_at,updated_at) VALUES(?,?,?,?,'QUEUED',1,?,?,?,?,?,?)",id,user,type,encoded,project,asset,version,plan,now(),now());access.audit(user,"TASK_CREATED",id);return id;
  }
  private static Map<String,Object> compactAnalysis(Map<String,Object> analysis){
    Map<String,Object> compact=new LinkedHashMap<>(analysis);
    if(analysis.get("boundaryLoops") instanceof List<?> loops)compact.put("boundaryLoops",loops.stream().map(item->{var loop=Values.object(item);loop.remove("points");loop.remove("vertexIndices");return loop;}).toList());
    return compact;
  }
  private static Map<String,Object> executionSnapshot(Map<String,Object> row){
    Map<String,Object> snapshot=new LinkedHashMap<>();
    for(String key:List.of("id","task_type","status","attempt","created_at","updated_at","worker_id","owner_username"))if(row.get(key)!=null)snapshot.putAll(Values.camel(Map.of(key,row.get(key))));
    snapshot.put("payload",Values.object(row.get("payload")));snapshot.put("result",Values.object(row.get("result_json")));return snapshot;
  }
  private static String summary(Map<String,Object> analysis){Map<String,Object> compact=compactAnalysis(analysis);String encoded=Values.encode(compact);return encoded.substring(0,Math.min(3500,encoded.length()));}
  private static void validateUnits(String units,String axis){if(!Set.of("mm","cm","m").contains(units)||!Set.of("Y","Z").contains(axis))throw Values.bad("单位或坐标系不合法");}
  private static Map<String,Object> job(String id){Map<String,Object> result=new LinkedHashMap<>();result.put("id",id);result.put("status","QUEUED");return result;}
  private static String id(){return UUID.randomUUID().toString();}
  private static Timestamp now(){return Timestamp.from(Instant.now());}
}
