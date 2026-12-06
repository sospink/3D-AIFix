package com.reform.platform.project;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import com.reform.platform.auth.Access;
import com.reform.platform.common.Values;

/**
 * Controls authenticated Web file bytes, including preview bytes. It is neither
 * DRM nor a restriction on the separate lease-authenticated Worker transport.
 */
@Service
public class DownloadPolicyService {
  public static final List<String> ROLES=List.of("OWNER","EDITOR","REVIEWER","VIEWER");
  public static final List<String> CATEGORIES=List.of("SOURCE","WORKING","CANDIDATE","REPORT","REFERENCE","ARCHIVE");
  private static final Map<String,String> TITLES=Map.of(
      "SOURCE","原始模型","WORKING","工作模型","CANDIDATE","候选模型与补片",
      "REPORT","分析与质量报告","REFERENCE","参考图片","ARCHIVE","归档流程清单与交付包");
  private final JdbcTemplate db;
  private final Access access;
  public DownloadPolicyService(JdbcTemplate db,Access access){this.db=db;this.access=access;}

  public Map<String,Object> get(String project,String user){
    // Current user validity, project membership/role, and the whole matrix are
    // read by one statement. No stale login-time role or mixed matrix revision.
    var rows=db.queryForList(
        "SELECT p.id,CASE WHEN u.role_name='ADMIN' OR p.owner_username=u.username THEN 'OWNER' ELSE m.member_role END AS policy_role,"
        +"d.revision,d.rules_json,d.updated_by,d.updated_at FROM projects p "
        +"JOIN app_users u ON u.username=? AND u.enabled=true AND u.deleted=false "
        +"LEFT JOIN project_members m ON m.project_id=p.id AND m.username=u.username "
        +"LEFT JOIN project_download_policies d ON d.project_id=p.id "
        +"WHERE p.id=? AND p.deleted=false AND (u.role_name='ADMIN' OR p.owner_username=u.username OR m.member_role IS NOT NULL)",user,project);
    if(rows.isEmpty())throw Values.missing();var row=rows.getFirst();String role=row.get("policy_role").toString();
    if(!ROLES.contains(role))throw Values.forbidden();
    var rules=row.get("rules_json")==null?defaults():validateRules(Values.object(row.get("rules_json")));
    Map<String,Object> result=new LinkedHashMap<>();
    result.put("projectId",project);result.put("revision",row.get("revision")==null?0:row.get("revision"));
    result.put("rules",rules);result.put("currentRole",role);result.put("effective",rules.get(role));
    result.put("canManage",role.equals("OWNER"));result.put("updatedBy",row.get("updated_by"));
    result.put("updatedAt",row.get("updated_at") instanceof Timestamp timestamp?timestamp.toInstant().toString():null);
    return result;
  }
  @Transactional(isolation=Isolation.READ_COMMITTED)
  public Map<String,Object> update(String project,Map<String,Object> input,String user){
    if(!input.keySet().equals(Set.of("revision","rules")))throw Values.bad("下载策略仅接受revision与完整rules矩阵");
    int expected=revision(input.get("revision"));var rules=validateRules(input.get("rules"));
    // IAM controls remain editable on archived projects and after OWNER denies its own file bytes.
    access.lockProject(project);access.own(project,user);
    var rows=db.queryForList("SELECT revision FROM project_download_policies WHERE project_id=? FOR UPDATE",project);
    int current=rows.isEmpty()?0:((Number)rows.getFirst().get("revision")).intValue();
    if(current!=expected)throw Values.conflict("下载策略已更新，请重新读取后再保存");
    if(rows.isEmpty())db.update("INSERT INTO project_download_policies(project_id,revision,rules_json,updated_by,updated_at) VALUES(?,?,?,?,?)",
        project,1,Values.encode(rules),user,Timestamp.from(Instant.now()));
    else db.update("UPDATE project_download_policies SET revision=?,rules_json=?,updated_by=?,updated_at=? WHERE project_id=?",
        current+1,Values.encode(rules),user,Timestamp.from(Instant.now()),project);
    access.own(project,user);
    access.audit(user,"DOWNLOAD_POLICY_UPDATED",project);return get(project,user);
  }
  public void require(String project,String category,String user){requireCategories(project,Set.of(category),user);}
  public void requireCategories(String project,Set<String> categories,String user){
    var snapshot=get(project,user);var effective=Values.object(snapshot.get("effective"));
    for(String category:categories){
      if(!CATEGORIES.contains(category))throw Values.forbidden();
      if(!Boolean.TRUE.equals(effective.get(category)))throw new org.springframework.web.server.ResponseStatusException(
          org.springframework.http.HttpStatus.FORBIDDEN,"当前角色没有"+TITLES.get(category)+"的文件访问权限");
    }
  }
  public record FileCategory(String projectId,String category){}
  /** Only server code calls this metadata classifier. It never grants access by URL possession. */
  public FileCategory fileCategory(String id,String expectedAsset,String expectedVersion){
    var rows=db.queryForList("SELECT a.project_id,f.asset_id,f.version_id,f.file_role,v.kind FROM asset_files f "
        +"JOIN asset_versions v ON v.id=f.version_id AND v.asset_id=f.asset_id "
        +"JOIN assets a ON a.id=f.asset_id AND a.deleted=false WHERE f.id=? AND f.published=true",id);
    if(rows.isEmpty())throw Values.missing();var row=rows.getFirst();
    if(expectedAsset!=null&&!expectedAsset.equals(row.get("asset_id"))||expectedVersion!=null&&!expectedVersion.equals(row.get("version_id")))
      throw Values.conflict("归档文件与保存的资产版本关系不一致");
    String category;
    if("report".equals(row.get("file_role")))category="REPORT";
    else category=switch(row.get("kind").toString()){
      case "SOURCE"->"SOURCE";case "CANONICAL"->"WORKING";case "CANDIDATE"->"CANDIDATE";default->throw Values.forbidden();
    };
    return new FileCategory(row.get("project_id").toString(),category);
  }
  public void requireFile(String id,String user){
    var category=fileCategory(id,null,null);require(category.projectId(),category.category(),user);
  }
  public FileCategory referenceCategory(String asset,String version,String id){
    var rows=db.queryForList("SELECT a.project_id FROM asset_references r "
        +"JOIN asset_versions v ON v.id=r.asset_version_id AND v.asset_id=r.asset_id "
        +"JOIN assets a ON a.id=r.asset_id AND a.deleted=false "
        +"WHERE r.id=? AND r.asset_id=? AND r.asset_version_id=? AND r.reference_kind='IMAGE' AND r.object_key IS NOT NULL",id,asset,version);
    if(rows.isEmpty())throw Values.missing();return new FileCategory(rows.getFirst().get("project_id").toString(),"REFERENCE");
  }
  public void requireReference(String asset,String version,String id,String user){
    var category=referenceCategory(asset,version,id);require(category.projectId(),category.category(),user);
  }
  private static Map<String,Map<String,Boolean>> defaults(){
    Map<String,Map<String,Boolean>> result=new LinkedHashMap<>();
    for(String role:ROLES){Map<String,Boolean> categories=new LinkedHashMap<>();for(String category:CATEGORIES)categories.put(category,true);result.put(role,categories);}
    return result;
  }
  private static Map<String,Map<String,Boolean>> validateRules(Object value){
    if(!(value instanceof Map<?,?> raw)||!raw.keySet().equals(Set.copyOf(ROLES)))throw Values.bad("下载策略必须完整包含OWNER、EDITOR、REVIEWER和VIEWER四个角色");
    Map<String,Map<String,Boolean>> result=new LinkedHashMap<>();
    for(String role:ROLES){
      if(!(raw.get(role) instanceof Map<?,?> categories)||!categories.keySet().equals(Set.copyOf(CATEGORIES)))throw Values.bad("每个角色必须完整提供六类文件访问策略");
      Map<String,Boolean> checked=new LinkedHashMap<>();
      for(String category:CATEGORIES){
        if(!(categories.get(category) instanceof Boolean allowed))throw Values.bad("下载策略必须为JSON布尔值，不接受字符串或数字");
        checked.put(category,allowed);
      }
      result.put(role,checked);
    }
    return result;
  }
  private static int revision(Object value){
    if(!(value instanceof Integer||value instanceof Long||value instanceof java.math.BigInteger))throw Values.bad("revision必须为非负JSON整数");
    try{int revision=new java.math.BigInteger(value.toString()).intValueExact();if(revision<0||revision==Integer.MAX_VALUE)throw new ArithmeticException();return revision;}
    catch(ArithmeticException error){throw Values.bad("revision超出支持范围");}
  }
}
