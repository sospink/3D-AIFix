package com.reform.platform.project;
import java.security.Principal;
import java.time.LocalDateTime;
import java.time.Clock;
import java.util.UUID;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.web.bind.annotation.*;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.reform.platform.common.Api;
@RestController @RequestMapping("/api/v1/projects")
public class ProjectController {
  private final ProjectMapper projects;
  public ProjectController(ProjectMapper projects){this.projects=projects;}
  public record Create(@NotBlank @Size(max=120) String name,@Size(max=2000) String description) {}
  @GetMapping public Object list(Principal user){
    return Api.data(projects.selectList(new QueryWrapper<Project>().eq("owner_username",user.getName()).orderByDesc("created_at")));
  }
  @PostMapping @ResponseStatus(HttpStatus.CREATED) public Object create(@Valid @RequestBody Create input,Principal user){
    var project=new Project(); project.setId(UUID.randomUUID().toString()); project.setOwnerUsername(user.getName());
    project.setName(input.name().trim()); project.setDescription(input.description()==null?"":input.description());
    project.setCreatedAt(LocalDateTime.now(Clock.systemUTC())); projects.insert(project); return Api.data(project);
  }
  @GetMapping("/{id}") public Object get(@PathVariable String id,Principal user){
    var project=projects.selectById(id);
    if(project==null || !project.getOwnerUsername().equals(user.getName())) throw new ResponseStatusException(HttpStatus.NOT_FOUND,"项目不存在或无访问权限");
    return Api.data(project);
  }
}
