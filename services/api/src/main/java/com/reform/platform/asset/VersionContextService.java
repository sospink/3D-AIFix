package com.reform.platform.asset;

import java.sql.Timestamp;
import java.time.Instant;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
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
import com.reform.platform.project.DownloadPolicyService;

@Service
public class VersionContextService {
  private final JdbcTemplate db;private final Access access;private final ObjectStorageService storage;private final DownloadPolicyService downloads;
  public VersionContextService(JdbcTemplate db,Access access,ObjectStorageService storage,DownloadPolicyService downloads){this.db=db;this.access=access;this.storage=storage;this.downloads=downloads;}
  @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
  public Map<String,Object> bundle(String asset,String version,String user){
    var binding=binding(asset,version,user,false);var snapshot=snapshot(version);
    var result=new LinkedHashMap<>(snapshot);
    result.put("readOnly",!editable(binding)||!access.isProjectActive(binding.get("project_id").toString())||!Set.of("OWNER","EDITOR").contains(access.projectRole(binding.get("project_id").toString(),user)));var rows=db.queryForList("SELECT updated_by,updated_at FROM asset_version_contexts WHERE asset_version_id=?",version);
    if(!rows.isEmpty())result.putAll(Values.camel(rows.getFirst()));
    return result;
  }
  public Map<String,Object> snapshot(String version){
    // Read revision and reference content in one SQL snapshot. No asset-before-project read locks.
    var rows=db.queryForList("SELECT c.revision AS context_revision,c.selection_json AS context_selection,r.* FROM asset_versions v LEFT JOIN asset_version_contexts c ON c.asset_version_id=v.id LEFT JOIN asset_references r ON r.asset_version_id=v.id AND r.deleted=false WHERE v.id=? ORDER BY r.created_at,r.id",version);
    int revision=rows.isEmpty()||rows.getFirst().get("context_revision")==null?0:((Number)rows.getFirst().get("context_revision")).intValue();
    var context=rows.isEmpty()?new LinkedHashMap<String,Object>():Values.object(rows.getFirst().get("context_selection"));
    context.put("assetVersionId",version);context.put("revision",revision);context.put("preserveObservedGeometry",true);context.put("source","USER_PROVIDED");
    context.putIfAbsent("selections",List.of());context.putIfAbsent("protectionNote","");
    var references=rows.stream().filter(row->row.get("id")!=null).map(this::reference).toList();
    return Map.of("assetVersionId",version,"revision",revision,"selectionContext",context,"references",references);
  }
  public int revision(String version){var rows=db.queryForList("SELECT revision FROM asset_version_contexts WHERE asset_version_id=?",version);return rows.isEmpty()?0:((Number)rows.getFirst().get("revision")).intValue();}
  @Transactional(isolation=Isolation.READ_COMMITTED) public Map<String,Object> update(String asset,String version,int expected,List<Map<String,Object>> selections,String protectionNote,String user){
    var state=write(asset,version,expected,user);
    var validated=validateSelections(selections,Values.object(state.get("analysis_json")));
    String note=text(protectionNote,2000,false,"保护说明");
    Map<String,Object> context=new LinkedHashMap<>();context.put("selections",validated);context.put("protectionNote",note);
    db.update("UPDATE asset_version_contexts SET selection_json=? WHERE asset_version_id=?",Values.encode(context),version);
    changed(asset,version,expected,user,"SELECTION_CONTEXT_UPDATED");return bundle(asset,version,user);
  }
  @Transactional(isolation=Isolation.READ_COMMITTED) public Map<String,Object> create(String asset,String version,int expected,String kind,String title,String description,List<Map<String,Object>> dimensions,String user){
    write(asset,version,expected,user);limit(version);
    if(kind==null||!Set.of("NOTE","DIMENSION").contains(kind))throw Values.bad("文字参考仅支持NOTE或DIMENSION，图片请上传PNG/JPEG");
    String validTitle=text(title,120,true,"参考名称"),validDescription=text(description,2000,kind.equals("NOTE"),"参考说明");
    var validDimensions=validateDimensions(kind,dimensions);
    String id=UUID.randomUUID().toString();
    db.update("INSERT INTO asset_references(id,asset_id,asset_version_id,reference_kind,title,description,dimensions_json,created_by,updated_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",id,asset,version,kind,validTitle,validDescription,Values.encode(validDimensions),user,user,now(),now());
    changed(asset,version,expected,user,"REFERENCE_CREATED");return bundle(asset,version,user);
  }
  @Transactional(isolation=Isolation.READ_COMMITTED) public Map<String,Object> image(String asset,String version,int expected,String title,String description,MultipartFile file,String user){
    write(asset,version,expected,user);limit(version);
    String validTitle=text(title,120,true,"参考名称"),validDescription=text(description,2000,false,"参考说明");
    var image=ReferenceImages.read(file);String id=UUID.randomUUID().toString(),key="references/"+asset+"/"+id+"."+image.format();
    try{storage.put(key,image.bytes(),image.mimeType());}
    catch(Exception error){throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"参考图片存储失败");}
    TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization(){public void afterCompletion(int status){if(status==STATUS_ROLLED_BACK){try{storage.delete(key);}catch(Exception ignored){/* Unpublished orphan is retained for operator cleanup. */}}}});
    db.update("INSERT INTO asset_references(id,asset_id,asset_version_id,reference_kind,title,description,dimensions_json,object_key,original_name,format_name,mime_type,byte_size,sha256,pixel_width,pixel_height,created_by,updated_by,created_at,updated_at) VALUES(?,?,?,'IMAGE',?,?,'[]',?,?,?,?,?,?,?,?,?,?,?,?)",id,asset,version,validTitle,validDescription,key,image.name(),image.format(),image.mimeType(),image.bytes().length,image.sha256(),image.width(),image.height(),user,user,now(),now());
    changed(asset,version,expected,user,"REFERENCE_IMAGE_UPLOADED");return bundle(asset,version,user);
  }
  @Transactional(isolation=Isolation.READ_COMMITTED) public Map<String,Object> edit(String asset,String version,String id,int expected,String title,String description,List<Map<String,Object>> dimensions,String user){
    write(asset,version,expected,user);var row=referenceRow(asset,version,id,false);
    if(title==null&&description==null&&dimensions==null)throw Values.bad("至少提供一个参考资料修改字段");
    String kind=row.get("reference_kind").toString();
    String validTitle=title==null?row.get("title").toString():text(title,120,true,"参考名称");
    String validDescription=description==null?row.get("description").toString():text(description,2000,kind.equals("NOTE"),"参考说明");
    var values=dimensions==null?list(row.get("dimensions_json")):validateDimensions(kind,dimensions);
    db.update("UPDATE asset_references SET title=?,description=?,dimensions_json=?,updated_by=?,updated_at=? WHERE id=?",validTitle,validDescription,Values.encode(values),user,now(),id);
    changed(asset,version,expected,user,"REFERENCE_UPDATED");return bundle(asset,version,user);
  }
  @Transactional(isolation=Isolation.READ_COMMITTED) public Map<String,Object> delete(String asset,String version,String id,int expected,String user){
    write(asset,version,expected,user);referenceRow(asset,version,id,false);
    db.update("UPDATE asset_references SET deleted=true,updated_by=?,updated_at=? WHERE id=?",user,now(),id);
    changed(asset,version,expected,user,"REFERENCE_REMOVED");return bundle(asset,version,user);
  }
  public record ImageContent(String name,String mimeType,byte[] bytes){}
  public ImageContent content(String asset,String version,String id,String user){
    binding(asset,version,user,false);
    // Removal only detaches the current reference. Historical plan/archive URLs retain bytes.
    var row=referenceRow(asset,version,id,true);
    if(!"IMAGE".equals(row.get("reference_kind")))throw Values.missing();
    downloads.requireReference(asset,version,id,user);
    byte[] bytes=storage.get(row.get("object_key").toString());
    downloads.requireReference(asset,version,id,user);
    return new ImageContent(row.get("original_name").toString(),row.get("mime_type").toString(),bytes);
  }
  private Map<String,Object> write(String asset,String version,int expected,String user){
    if(expected<0)throw Values.bad("revision必须为非负整数");
    var binding=binding(asset,version,user,true);access.edit(binding.get("project_id").toString(),user);
    if(!editable(binding))throw Values.conflict("历史版本或未分析版本的上下文只读");
    var existing=db.queryForList("SELECT revision FROM asset_version_contexts WHERE asset_version_id=? FOR UPDATE",version);
    if(existing.isEmpty())db.update("INSERT INTO asset_version_contexts(asset_version_id,asset_id,revision,selection_json,updated_by,updated_at) VALUES(?,?,0,'{}',?,?)",version,asset,user,now());
    int current=existing.isEmpty()?0:((Number)existing.getFirst().get("revision")).intValue();
    if(current!=expected)throw Values.conflict("上下文或参考资料已更新，请刷新后再修改");
    return binding;
  }
  private Map<String,Object> binding(String asset,String version,String user,boolean lock){
    if(lock){
      var located=db.queryForList("SELECT project_id FROM assets WHERE id=? AND deleted=false",asset);
      if(located.isEmpty())throw Values.missing();access.lockProject(located.getFirst().get("project_id").toString());
    }
    var assets=db.queryForList("SELECT id,project_id,current_version_id FROM assets WHERE id=? AND deleted=false"+(lock?" FOR UPDATE":""),asset);
    if(assets.isEmpty())throw Values.missing();var row=new LinkedHashMap<>(assets.getFirst());access.view(row.get("project_id").toString(),user);
    var versions=db.queryForList("SELECT id,status,analysis_json FROM asset_versions WHERE id=? AND asset_id=?",version,asset);
    if(versions.isEmpty())throw Values.missing();row.put("version_id",version);row.put("version_status",versions.getFirst().get("status"));row.put("analysis_json",versions.getFirst().get("analysis_json"));return row;
  }
  private static boolean editable(Map<String,Object> binding){return binding.get("version_id").equals(binding.get("current_version_id"))&&"READY".equals(binding.get("version_status"))&&binding.get("analysis_json")!=null;}
  private void changed(String asset,String version,int expected,String user,String action){
    int updated=db.update("UPDATE asset_version_contexts SET revision=revision+1,updated_by=?,updated_at=? WHERE asset_version_id=? AND revision=?",user,now(),version,expected);
    if(updated!=1)throw Values.conflict("上下文revision已改变，请刷新");
    db.update("UPDATE repair_plans SET status='STALE' WHERE asset_id=? AND input_version_id=? AND status IN ('GENERATING','DRAFT')",asset,version);
    access.audit(user,action,asset);
  }
  private void limit(String version){if(db.queryForObject("SELECT COUNT(*) FROM asset_references WHERE asset_version_id=? AND deleted=false",Integer.class,version)>=12)throw Values.bad("每个版本最多12条参考资料");}
  private Map<String,Object> referenceRow(String asset,String version,String id,boolean deleted){
    var rows=db.queryForList("SELECT * FROM asset_references WHERE id=? AND asset_id=? AND asset_version_id=?"+(deleted?"":" AND deleted=false"),id,asset,version);
    if(rows.isEmpty())throw Values.missing();return rows.getFirst();
  }
  private Map<String,Object> reference(Map<String,Object> row){
    Map<String,Object> result=new LinkedHashMap<>();
    result.put("id",row.get("id"));result.put("assetVersionId",row.get("asset_version_id"));result.put("kind",row.get("reference_kind"));result.put("title",row.get("title"));result.put("description",row.get("description"));result.put("dimensions",list(row.get("dimensions_json")));
    result.put("source","USER_PROVIDED");result.put("visualAnalysisPerformed",false);result.put("createdAt",isoTime(row.get("created_at")));result.put("createdBy",row.get("created_by"));
    if("IMAGE".equals(row.get("reference_kind"))){
      Map<String,Object> file=new LinkedHashMap<>();
      file.put("id",row.get("id"));file.put("name",row.get("original_name"));file.put("format",row.get("format_name"));file.put("mimeType",row.get("mime_type"));file.put("byteSize",row.get("byte_size"));file.put("sha256",row.get("sha256"));file.put("width",row.get("pixel_width"));file.put("height",row.get("pixel_height"));
      file.put("contentUrl","/api/v1/assets/"+row.get("asset_id")+"/versions/"+row.get("asset_version_id")+"/references/"+row.get("id")+"/content");result.put("file",file);
    }return result;
  }
  private static List<Map<String,Object>> validateSelections(List<Map<String,Object>> input,Map<String,Object> analysis){
    if(input==null)throw Values.bad("请提供selections数组（可为空）");
    if(input.size()>20)throw Values.bad("最多标记20个实际边界");
    Set<String> actual=new HashSet<>();if(analysis.get("boundaryLoops") instanceof List<?> loops)for(Object loop:loops)if(loop instanceof Map<?,?> map&&map.get("id") instanceof String id)actual.add(id);
    List<Map<String,Object>> result=new ArrayList<>();Set<String> seen=new HashSet<>();
    for(var raw:input){
      if(raw==null||raw.keySet().stream().anyMatch(key->!Set.of("boundaryLoopId","role","name","note").contains(key)))throw Values.bad("选区字段不合法");
      String id=text(raw.get("boundaryLoopId"),100,true,"边界ID"),role=text(raw.get("role"),16,true,"边界角色");
      if(!actual.contains(id)||!seen.add(id)||!Set.of("REPAIR","OPENING").contains(role))throw Values.bad("选区必须来自本版本实际边界，角色为REPAIR或OPENING且不能重复");
      Map<String,Object> selection=new LinkedHashMap<>();selection.put("boundaryLoopId",id);selection.put("role",role);selection.put("note",text(raw.get("note"),1000,false,"选区说明"));
      if(raw.containsKey("name"))selection.put("name",text(raw.get("name"),80,false,"选区名称"));result.add(selection);
    }return result;
  }
  private static List<Map<String,Object>> validateDimensions(String kind,List<Map<String,Object>> input){
    if(input==null)input=List.of();
    if(input.size()>12||kind.equals("DIMENSION")&&input.isEmpty()||!kind.equals("DIMENSION")&&!input.isEmpty())throw Values.bad("DIMENSION需提供1至12项尺寸，其他参考不能附带尺寸");
    List<Map<String,Object>> result=new ArrayList<>();
    for(var raw:input){
      if(raw==null||!raw.keySet().equals(Set.of("label","value","unit")))throw Values.bad("尺寸仅允许label/value/unit");
      String label=text(raw.get("label"),100,true,"尺寸标签"),unit=text(raw.get("unit"),2,true,"尺寸单位");
      if(!Set.of("mm","cm","m").contains(unit)||!(raw.get("value") instanceof Number value)||!Double.isFinite(value.doubleValue())||value.doubleValue()<=0||value.doubleValue()>1_000_000)throw Values.bad("尺寸必须为有限正数、最多100万，单位mm/cm/m");
      result.add(Map.of("label",label,"value",((Number)raw.get("value")).doubleValue(),"unit",unit));
    }return result;
  }
  private static String text(Object value,int max,boolean required,String label){
    if(value==null){if(required)throw Values.bad(label+"不能为空");return "";}
    if(!(value instanceof String text)||text.length()>max||required&&text.isBlank()||text.indexOf('\u0000')>=0)throw Values.bad(label+"不合法或长度超过"+max);
    return ((String)value).trim();
  }
  public static List<Map<String,Object>> list(Object encoded){
    if(encoded==null)return List.of();if(encoded instanceof List<?> values)return values.stream().map(Values::object).toList();
    try{return Values.JSON.readValue(encoded.toString(),List.class);}
    catch(Exception error){throw Values.bad("参考资料快照格式不正确");}
  }
  public static Map<String,Object> fromPlan(Map<String,Object> row){
    if(row.get("context_revision")==null||row.get("selection_context_json")==null||row.get("references_snapshot_json")==null)return null;
    return Map.of("assetVersionId",row.get("input_version_id"),"revision",row.get("context_revision"),
        "selectionContext",Values.object(row.get("selection_context_json")),"references",list(row.get("references_snapshot_json")));
  }
  public static Map<String,Object> fromPayload(Map<String,Object> payload){
    return Map.of("assetVersionId",payload.get("assetVersionId"),"revision",payload.getOrDefault("contextRevision",0),
        "selectionContext",Values.object(payload.get("selectionContext")),"references",list(payload.get("references")));
  }
  public static Map<String,Object> executionPayload(Map<String,Object> payload){
    Map<String,Object> result=new LinkedHashMap<>(payload);
    // Provenance stays in Java task/plan/archive records; text recipes already appear in actual goal.
    result.remove("templateSnapshot");
    if(payload.get("assetVersionId") instanceof String&&payload.get("references") instanceof List<?>)result.put("references",list(payload.get("references")).stream().map(raw->{
      var ref=new LinkedHashMap<>(raw);if(ref.get("file") instanceof Map<?,?>){var file=Values.object(ref.get("file"));file.remove("contentUrl");ref.put("file",file);}return ref;
    }).toList());return result;
  }
  public static void validateTarget(Map<String,Object> snapshot,Map<String,Object> parameters,Map<String,Object> analysis){
    Map<String,Object> context=Values.object(snapshot.get("selectionContext"));List<Map<String,Object>> selections=list(context.get("selections"));
    if(!selections.isEmpty()){
      Object boundary=parameters.get("boundaryLoopId");
      if(boundary==null&&analysis.get("boundaryLoops") instanceof List<?> loops&&loops.size()==1)boundary=Values.object(loops.getFirst()).get("id");
      final Object target=boundary;
      if(target==null||selections.stream().noneMatch(row->target.equals(row.get("boundaryLoopId"))&&"REPAIR".equals(row.get("role"))))throw Values.conflict("执行目标必须是已标记REPAIR的实际边界，不能修补OPENING或未指定区域");
    }
    Map<String,Double> dimensions=new LinkedHashMap<>();
    for(var ref:list(snapshot.get("references")))if("DIMENSION".equals(ref.get("kind")))for(var dimension:list(ref.get("dimensions"))){
      String key=Normalizer.normalize(dimension.get("label").toString(),Normalizer.Form.NFKC).replaceAll("\\s+","").toLowerCase(Locale.ROOT);
      double value=((Number)dimension.get("value")).doubleValue()*switch(dimension.get("unit").toString()){case "m"->1000;case "cm"->10;default->1;};
      Double old=dimensions.putIfAbsent(key,value);if(old!=null&&Math.abs(old-value)>Math.max(1e-6,Math.max(Math.abs(old),Math.abs(value))*1e-9))throw Values.conflict("用户提供的同名尺寸互相冲突，请先核实参考资料");
    }
  }
  private static String isoTime(Object value){if(value instanceof Timestamp timestamp)return timestamp.toInstant().toString();if(value instanceof Instant instant)return instant.toString();return value.toString();}
  private static Timestamp now(){return Timestamp.from(Instant.now());}
}
