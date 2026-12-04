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
@RestController @RequestMapping("/api/v1/system")
public class SystemController {
  private final JdbcTemplate db;private final ObjectStorageService storage;
  @Value("${app.harness-enabled:false}") private boolean harnessEnabled;
  public SystemController(JdbcTemplate db,ObjectStorageService storage){this.db=db;this.storage=storage;}
  @GetMapping("/status") public Object status(){
    boolean database;
    try{database=db.queryForObject("SELECT 1",Integer.class)==1;}catch(Exception error){database=false;}
    var since=Timestamp.from(Instant.now().minusSeconds(30));
    int active=database?db.queryForObject("SELECT COUNT(*) FROM worker_nodes WHERE last_seen>? AND capabilities LIKE '%SYSTEM_PROBE%'",Integer.class,since):0;
    int planners=database?db.queryForObject("SELECT COUNT(*) FROM worker_nodes WHERE last_seen>? AND capabilities LIKE '%AGENT_PLAN%'",Integer.class,since):0;
    return Api.data(Map.of("api","UP","database",database?"UP":"DOWN","storage",storage.status(),"worker",active>0?"UP":"NOT_CONNECTED","harness",!harnessEnabled?"NOT_CONFIGURED":planners>0?"UP":"NOT_CONNECTED","mode","FRAMEWORK","repairAvailable",false));
  }
  @PostMapping("/storage-probe") public Object probe(){return Api.data(Map.of("roundTrip",storage.probe()));}
}
