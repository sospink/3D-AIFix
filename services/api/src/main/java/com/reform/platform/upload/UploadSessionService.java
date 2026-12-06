package com.reform.platform.upload;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import com.reform.platform.asset.WorkflowService;
import com.reform.platform.auth.Access;
import com.reform.platform.common.Values;
import com.reform.platform.storage.ObjectStorageService;

/** Persistent, bounded upload sessions. Project -> session is the common write lock order. */
@Service
public class UploadSessionService {
  public static final int CHUNK_BYTES=8*1024*1024;
  public static final long MAX_BYTES=100L*1024*1024;
  private static final Set<String> STATUSES=Set.of("ALL","OPEN","COMPLETED","CANCELLED","EXPIRED");
  private static final Set<String> FIELDS=Set.of("projectId","name","filename","sizeBytes","sha256","units","upAxis","idempotencyKey");
  private static final Logger log=LoggerFactory.getLogger(UploadSessionService.class);
  private final JdbcTemplate db;
  private final Access access;
  private final ObjectStorageService storage;
  private final WorkflowService flow;
  private final TransactionTemplate cleanupTransaction;
  private final TransactionTemplate chunkTransaction;
  public UploadSessionService(JdbcTemplate db,Access access,ObjectStorageService storage,WorkflowService flow,PlatformTransactionManager manager){
    this.db=db;this.access=access;this.storage=storage;this.flow=flow;
    cleanupTransaction=new TransactionTemplate(manager);
    cleanupTransaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    cleanupTransaction.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
    chunkTransaction=new TransactionTemplate(manager);
    chunkTransaction.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
  }
  @Transactional(isolation=Isolation.READ_COMMITTED)
  public Map<String,Object> create(Map<String,Object> input,String user){
    if(!input.keySet().equals(FIELDS))throw Values.bad("上传会话字段不完整或存在未知字段");
    String project=text(input,"projectId",36),name=text(input,"name",160),filename=rawText(input,"filename",240);
    String units=text(input,"units",8),upAxis=text(input,"upAxis",8),key=text(input,"idempotencyKey",128);
    if(!key.matches("[A-Za-z0-9_-]{16,128}"))throw Values.bad("幂等键需为16至128位字母、数字、连字符或下划线");
    if(filename.contains("/")||filename.contains("\\")||filename.chars().anyMatch(c->c<32||c==127))throw Values.bad("文件名必须为不含路径的安全文件名");
    int dot=filename.lastIndexOf('.');String format=dot<0?"":filename.substring(dot+1).toLowerCase(Locale.ROOT);
    if(!Set.of("obj","stl","glb","ply").contains(format))throw Values.bad("仅支持OBJ、STL、GLB和带面的PLY网格");
    if(!Set.of("mm","cm","m").contains(units)||!Set.of("Y","Z").contains(upAxis))throw Values.bad("模型单位或向上轴不支持");
    long bytes=integer(input.get("sizeBytes"));
    if(bytes<1)throw Values.bad("文件不能为空");
    if(bytes>MAX_BYTES)throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE,"文件不能超过100MiB");
    String hash=hash(input.get("sha256"));
    access.lockProject(project);access.edit(project,user);
    Map<String,Object> metadata=new LinkedHashMap<>();
    metadata.put("name",name);metadata.put("filename",filename);metadata.put("sizeBytes",bytes);
    metadata.put("sha256",hash);metadata.put("units",units);metadata.put("upAxis",upAxis);
    String fingerprint=digest(Values.encode(metadata).getBytes(java.nio.charset.StandardCharsets.UTF_8));
    var previous=db.queryForList("SELECT * FROM upload_sessions WHERE project_id=? AND created_by=? AND idempotency_key=? FOR UPDATE",project,user,key);
    if(!previous.isEmpty()){
      var row=previous.getFirst();
      if(!fingerprint.equals(row.get("metadata_sha256")))throw Values.conflict("相同幂等键不能用于不同文件或导入配置");
      return response(row);
    }
    // Project lock alone does not serialize sessions in different projects; the user row caps total temporary storage.
    db.queryForList("SELECT username FROM app_users WHERE username=? FOR UPDATE",user);
    if(db.queryForObject("SELECT COUNT(*) FROM upload_sessions WHERE created_by=? AND status='OPEN' AND expires_at>?",Integer.class,user,now())>=10)
      throw Values.conflict("最多保留10个未完成上传，请先继续或取消已有上传");
    String id=UUID.randomUUID().toString();Instant created=Instant.now();int count=(int)((bytes+CHUNK_BYTES-1)/CHUNK_BYTES);
    db.update("INSERT INTO upload_sessions(id,project_id,created_by,idempotency_key,metadata_sha256,asset_name,filename,format_name,size_bytes,sha256,units,up_axis,chunk_size_bytes,chunk_count,status,created_at,updated_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,'OPEN',?,?,?)",
        id,project,user,key,fingerprint,name,filename,format,bytes,hash,units,upAxis,CHUNK_BYTES,count,Timestamp.from(created),Timestamp.from(created),Timestamp.from(created.plusSeconds(24*60*60)));
    access.audit(user,"UPLOAD_SESSION_CREATED",id);return response(row(id));
  }
  public Map<String,Object> list(String project,String status,int page,int size,String user){
    access.view(project,user);Values.page(page);Values.size(size);
    if(!STATUSES.contains(status))throw Values.bad("上传状态必须为ALL、OPEN、COMPLETED、CANCELLED或EXPIRED");
    List<Object> args=new ArrayList<>(List.of(project,user));String where="project_id=? AND created_by=?";
    if(status.equals("OPEN")){where+=" AND status='OPEN' AND expires_at>?";args.add(now());}
    else if(status.equals("EXPIRED")){where+=" AND (status='EXPIRED' OR (status='OPEN' AND expires_at<=?))";args.add(now());}
    else if(!status.equals("ALL")){where+=" AND status=?";args.add(status);}
    Long total=db.queryForObject("SELECT COUNT(*) FROM upload_sessions WHERE "+where,Long.class,args.toArray());
    args.add(size);args.add((page-1)*size);
    var sessions=db.queryForList("SELECT * FROM upload_sessions WHERE "+where+" ORDER BY created_at DESC,id LIMIT ? OFFSET ?",args.toArray());
    return Values.page(sessions.stream().map(this::response).toList(),total,page,size);
  }
  public Map<String,Object> get(String id,String user){return response(owned(id,user,false));}
  public Map<String,Object> chunk(String id,int index,String suppliedHash,MultipartFile file,String user){
    // No transaction is held while committing the durable intent. In particular,
    // ten concurrent outer transactions must not each wait for an eleventh pool connection.
    var initial=owned(id,user,false);requireOpen(initial);
    int count=((Number)initial.get("chunk_count")).intValue();
    if(index<0||index>=count)throw Values.bad("分块索引超出本次文件范围");
    long total=((Number)initial.get("size_bytes")).longValue();
    int expected=(int)Math.min(CHUNK_BYTES,total-(long)index*CHUNK_BYTES);
    if(file.getSize()!=expected)throw Values.bad("分块字节数与上传会话不符");
    String hash=hash(suppliedHash);byte[] bytes;
    try{bytes=file.getBytes();}catch(IOException error){throw Values.bad("无法读取分块");}
    if(bytes.length!=expected||!digest(bytes).equals(hash))throw Values.bad("分块SHA-256校验失败");
    String object="upload-staging/"+id+"/"+index+"-"+UUID.randomUUID();
    // A durable intent survives process loss between S3 put and the chunk transaction commit.
    cleanupTransaction.executeWithoutResult(transaction->db.update("INSERT INTO upload_staging_objects(object_key,session_id,created_at) VALUES(?,?,?)",object,id,now()));
    try{
      return chunkTransaction.execute(transaction->{
        var row=owned(id,user,true);access.edit(row.get("project_id").toString(),user);requireOpen(row);
        var saved=db.queryForList("SELECT * FROM upload_session_chunks WHERE session_id=? AND chunk_index=?",id,index);
        if(!saved.isEmpty()){
          var original=saved.getFirst();
          if(!hash.equals(original.get("sha256"))||((Number)original.get("size_bytes")).intValue()!=expected)throw Values.conflict("已登记分块不能替换为不同内容，请创建新的上传会话");
          return response(row);
        }
        // The durable intent was committed before waiting for the project lock.
        // A very old waiting request may have been reclaimed; never write an
        // object unless its already-committed recovery record still exists.
        if(db.queryForObject("SELECT COUNT(*) FROM upload_staging_objects WHERE object_key=? AND session_id=?",Integer.class,object,id)!=1)
          throw Values.conflict("本次分块上传等待过久，请重试此分块");
        storage.put(object,bytes,"application/octet-stream");
        db.update("INSERT INTO upload_session_chunks(session_id,chunk_index,size_bytes,sha256,object_key,created_at) VALUES(?,?,?,?,?,?)",id,index,expected,hash,object,now());
        db.update("UPDATE upload_sessions SET updated_at=?,cleanup_pending=true WHERE id=?",now(),id);
        return response(row(id));
      });
    }finally{
      // Reclaim only this finished attempt. Other requests may have durable
      // intents but still be waiting to enter their project/session transaction.
      cleanQuietly(id,object);
    }
  }
  @Transactional(isolation=Isolation.READ_COMMITTED)
  public Map<String,Object> complete(String id,String user){
    var row=owned(id,user,true);
    if("COMPLETED".equals(row.get("status")))return completedAsset(row,user);
    access.edit(row.get("project_id").toString(),user);requireOpen(row);
    var chunks=db.queryForList("SELECT * FROM upload_session_chunks WHERE session_id=? ORDER BY chunk_index",id);
    if(chunks.size()!=((Number)row.get("chunk_count")).intValue())throw Values.conflict("尚有分块未上传，请先继续上传");
    int length=((Number)row.get("size_bytes")).intValue();ByteArrayOutputStream assembled=new ByteArrayOutputStream(length);
    for(int index=0;index<chunks.size();index++){
      var item=chunks.get(index);
      if(((Number)item.get("chunk_index")).intValue()!=index)throw Values.conflict("分块清单不完整");
      byte[] data=storage.get(item.get("object_key").toString());
      if(data.length!=((Number)item.get("size_bytes")).intValue()||!digest(data).equals(item.get("sha256")))throw Values.conflict("已存储分块完整性检查失败，请取消本次会话并重新上传");
      if((long)assembled.size()+data.length>length)throw Values.conflict("分块总长度超过声明文件大小");
      assembled.writeBytes(data);
    }
    byte[] bytes=assembled.toByteArray();
    if(bytes.length!=length||!digest(bytes).equals(row.get("sha256")))throw Values.bad("完整文件SHA-256校验失败，未创建资产");
    var asset=flow.upload(row.get("project_id").toString(),row.get("asset_name").toString(),row.get("units").toString(),row.get("up_axis").toString(),new MemoryFile(row.get("filename").toString(),bytes),user);
    db.update("UPDATE upload_sessions SET status='COMPLETED',asset_id=?,task_id=?,updated_at=? WHERE id=?",asset.get("id"),asset.get("taskId"),now(),id);
    access.audit(user,"UPLOAD_SESSION_COMPLETED",id);return asset;
  }
  @Transactional(isolation=Isolation.READ_COMMITTED)
  public void cancel(String id,String user){
    var row=owned(id,user,true);access.edit(row.get("project_id").toString(),user);
    if("COMPLETED".equals(row.get("status")))throw Values.conflict("上传已完成，不能取消已生成的资产");
    if("CANCELLED".equals(row.get("status"))||"EXPIRED".equals(status(row)))return;
    db.update("UPDATE upload_sessions SET status='CANCELLED',updated_at=? WHERE id=?",now(),id);
    access.audit(user,"UPLOAD_SESSION_CANCELLED",id);
  }
  private Map<String,Object> completedAsset(Map<String,Object> row,String user){
    var asset=flow.detail(row.get("asset_id").toString(),user);asset.put("taskId",row.get("task_id"));return asset;
  }
  private Map<String,Object> owned(String id,String user,boolean lock){
    var initial=row(id);
    if(!user.equals(initial.get("created_by")))throw Values.missing();
    String project=initial.get("project_id").toString();
    if(lock)access.lockProject(project);
    access.view(project,user);
    if(!lock)return initial;
    var rows=db.queryForList("SELECT * FROM upload_sessions WHERE id=? FOR UPDATE",id);
    if(rows.isEmpty())throw Values.missing();return rows.getFirst();
  }
  private Map<String,Object> row(String id){
    var rows=db.queryForList("SELECT * FROM upload_sessions WHERE id=?",id);
    if(rows.isEmpty())throw Values.missing();return rows.getFirst();
  }
  private String status(Map<String,Object> row){
    return "OPEN".equals(row.get("status"))&& !((Timestamp)row.get("expires_at")).toInstant().isAfter(Instant.now())?"EXPIRED":row.get("status").toString();
  }
  private void requireOpen(Map<String,Object> row){
    if(!status(row).equals("OPEN"))throw Values.conflict("上传会话已完成、取消或过期，请创建新的上传会话");
  }
  private Map<String,Object> response(Map<String,Object> row){
    Map<String,Object> result=new LinkedHashMap<>();
    result.put("id",row.get("id"));result.put("projectId",row.get("project_id"));result.put("name",row.get("asset_name"));result.put("filename",row.get("filename"));
    result.put("sizeBytes",row.get("size_bytes"));result.put("sha256",row.get("sha256"));result.put("units",row.get("units"));result.put("upAxis",row.get("up_axis"));
    result.put("status",status(row));result.put("chunkSizeBytes",row.get("chunk_size_bytes"));result.put("chunkCount",row.get("chunk_count"));
    var chunks=db.queryForList("SELECT chunk_index,size_bytes,sha256 FROM upload_session_chunks WHERE session_id=? ORDER BY chunk_index",row.get("id"));
    result.put("uploadedChunks",chunks.stream().map(item->Map.of("index",item.get("chunk_index"),"sizeBytes",item.get("size_bytes"),"sha256",item.get("sha256"))).toList());
    result.put("uploadedBytes",chunks.stream().mapToLong(item->((Number)item.get("size_bytes")).longValue()).sum());
    result.put("assetId",row.get("asset_id"));result.put("taskId",row.get("task_id"));
    for(String field:List.of("created","updated","expires"))result.put(field+"At",((Timestamp)row.get(field+"_at")).toInstant().toString());
    return result;
  }
  @Scheduled(initialDelay=60000,fixedDelay=60000)
  public void cleanupExpired(){
    var ids=db.queryForList("SELECT us.id FROM upload_sessions us WHERE (us.status='OPEN' AND us.expires_at<=?) OR (us.status<>'OPEN' AND us.cleanup_pending=true) OR EXISTS(SELECT 1 FROM upload_staging_objects so WHERE so.session_id=us.id AND so.created_at<? AND NOT EXISTS(SELECT 1 FROM upload_session_chunks c WHERE c.object_key=so.object_key)) ORDER BY us.updated_at LIMIT 20",String.class,now(),Timestamp.from(Instant.now().minusSeconds(60)));
    ids.forEach(this::cleanQuietly);
  }
  private void cleanQuietly(String id){
    cleanQuietly(id,null);
  }
  private void cleanQuietly(String id,String finishedObject){
    try{
      cleanupTransaction.executeWithoutResult(transaction->{
        var initial=db.queryForList("SELECT project_id FROM upload_sessions WHERE id=?",id);if(initial.isEmpty())return;
        // Deleted projects still need bounded staging cleanup, without granting any business access.
        db.queryForList("SELECT id FROM projects WHERE id=? FOR UPDATE",initial.getFirst().get("project_id"));
        var rows=db.queryForList("SELECT * FROM upload_sessions WHERE id=? FOR UPDATE",id);if(rows.isEmpty())return;var row=rows.getFirst();
        if("EXPIRED".equals(status(row))&&"OPEN".equals(row.get("status"))){
          db.update("UPDATE upload_sessions SET status='EXPIRED',updated_at=? WHERE id=?",now(),id);
          access.audit(row.get("created_by").toString(),"UPLOAD_SESSION_EXPIRED",id);
        }
        boolean terminal=!"OPEN".equals(row.get("status"))||"EXPIRED".equals(status(row));
        if(terminal){
          for(var chunk:db.queryForList("SELECT object_key FROM upload_session_chunks WHERE session_id=?",id))storage.delete(chunk.get("object_key").toString());
          for(String key:db.queryForList("SELECT object_key FROM upload_staging_objects WHERE session_id=?",String.class,id)){
            storage.delete(key);db.update("DELETE FROM upload_staging_objects WHERE object_key=?",key);
          }
          db.update("UPDATE upload_sessions SET cleanup_pending=false WHERE id=?",id);
        }else{
          // The lock excludes active writers, but not requests waiting for the
          // lock after registering an intent. Immediate cleanup owns only its
          // own finished attempt; periodic cleanup uses age plus the writer's
          // mandatory pre-put intent recheck above as the crash-safety barrier.
          List<String> abandoned=finishedObject!=null
            ?db.queryForList("SELECT so.object_key FROM upload_staging_objects so WHERE so.session_id=? AND so.object_key=? AND NOT EXISTS(SELECT 1 FROM upload_session_chunks c WHERE c.object_key=so.object_key)",String.class,id,finishedObject)
            :db.queryForList("SELECT so.object_key FROM upload_staging_objects so WHERE so.session_id=? AND so.created_at<? AND NOT EXISTS(SELECT 1 FROM upload_session_chunks c WHERE c.object_key=so.object_key)",String.class,id,Timestamp.from(Instant.now().minusSeconds(60)));
          for(String key:abandoned){
            storage.delete(key);db.update("DELETE FROM upload_staging_objects WHERE object_key=?",key);
          }
        }
      });
    }catch(Exception error){log.warn("Upload staging cleanup deferred for session {} ({})",id,error.getClass().getSimpleName());}
  }
  private static String text(Map<String,Object> input,String field,int maximum){
    return rawText(input,field,maximum).trim();
  }
  private static String rawText(Map<String,Object> input,String field,int maximum){
    if(!(input.get(field) instanceof String value)||value.isBlank()||value.length()>maximum)throw Values.bad(field+"不能为空且长度超限");
    return value;
  }
  private static long integer(Object value){
    if(!(value instanceof Byte||value instanceof Short||value instanceof Integer||value instanceof Long))throw Values.bad("sizeBytes必须为整数");
    return ((Number)value).longValue();
  }
  private static String hash(Object value){
    if(!(value instanceof String hash)||!hash.matches("[a-fA-F0-9]{64}"))throw Values.bad("SHA-256必须为64位十六进制");
    return hash.toLowerCase(Locale.ROOT);
  }
  private static Timestamp now(){return Timestamp.from(Instant.now());}
  static String digest(byte[] bytes){
    try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));}catch(NoSuchAlgorithmException impossible){throw new IllegalStateException(impossible);}
  }
  private record MemoryFile(String filename,byte[] bytes) implements MultipartFile {
    public String getName(){return "file";}public String getOriginalFilename(){return filename;}public String getContentType(){return "application/octet-stream";}
    public boolean isEmpty(){return bytes.length==0;}public long getSize(){return bytes.length;}public byte[] getBytes(){return bytes;}
    public InputStream getInputStream(){return new ByteArrayInputStream(bytes);}public void transferTo(File target)throws IOException{Files.write(target.toPath(),bytes);}
  }
}
