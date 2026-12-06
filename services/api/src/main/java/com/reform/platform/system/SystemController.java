package com.reform.platform.system;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.security.access.prepost.PreAuthorize;
import com.reform.platform.common.Api;
import com.reform.platform.storage.ObjectStorageService;
import org.springframework.beans.factory.annotation.Value;
import com.reform.platform.vision.ReferenceVisionService;
@RestController @RequestMapping("/api/v1/system")
public class SystemController {
  private final JdbcTemplate db;private final ObjectStorageService storage;
  private final ReferenceVisionService vision;
  @Value("${app.harness-enabled:false}") private boolean harnessEnabled;
  @Value("${DEEPSEEK_API_KEY:}") private String deepseekKey;
  @Value("${DEEPSEEK_MODEL:}") private String deepseekModel;
  @Value("${AI_PROXY_API_KEY:}") private String proxyKey;
  @Value("${AI_PROXY_MODEL:}") private String proxyModel;
  @Value("${HARNESS_PROVIDER:deepseek}") private String plannerProvider;
  public SystemController(JdbcTemplate db,ObjectStorageService storage,ReferenceVisionService vision){this.db=db;this.storage=storage;this.vision=vision;}
  @GetMapping("/status") public Object status(){
    boolean database;
    try{database=db.queryForObject("SELECT 1",Integer.class)==1;}catch(Exception error){database=false;}
    var since=Timestamp.from(Instant.now().minusSeconds(30));
    int active=database?db.queryForObject("SELECT COUNT(*) FROM worker_nodes WHERE last_seen>? AND capabilities LIKE '%SYSTEM_PROBE%'",Integer.class,since):0;
    int planners=database?db.queryForObject("SELECT COUNT(*) FROM worker_nodes WHERE last_seen>? AND capabilities LIKE '%AGENT_PLAN%'",Integer.class,since):0;
    int repairWorkers=database?db.queryForObject("SELECT COUNT(*) FROM worker_nodes WHERE last_seen>? AND capabilities LIKE '%REPAIR_MODEL%'",Integer.class,since):0;
    String storageState=storage.status();
    return Api.data(Map.of("api","UP","database",database?"UP":"DOWN","storage",storageState,"worker",active>0?"UP":"NOT_CONNECTED","harness",!harnessEnabled?"NOT_CONFIGURED":planners>0?"UP":"NOT_CONNECTED","mode","PILOT","repairAvailable",database&&storageState.equals("UP")&&repairWorkers>0));
  }
  @PostMapping("/storage-probe") public Object probe(){return Api.data(Map.of("roundTrip",storage.probe()));}
  @GetMapping("/resources") public Object resources(){
    return Api.data(Map.of("harnessEnabled",harnessEnabled,"geometryWorker","CPU",
        "formats",java.util.List.of("obj","stl","glb","ply"),"maxUploadBytes",100L*1024*1024,
        "providers",Map.of("deepseek",Map.of("configured",!deepseekKey.isBlank(),"model",deepseekModel),
            "proxy",Map.of("configured",!proxyKey.isBlank(),"model",proxyModel)),
        "storage",storage.status(),"gpuConfigured",false,
        "activePlannerProvider",plannerProvider,"activePlannerModel",plannerProvider.equals("proxy")?proxyModel:deepseekModel,
        "referenceVision",vision.capabilities()));
  }
}
