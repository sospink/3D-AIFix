package com.reform.platform.project;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import java.time.LocalDateTime;
@TableName("projects")
public class Project {
  @TableId private String id;
  private String ownerUsername;
  private String name;
  private String description;
  private LocalDateTime createdAt;
  public String getId(){return id;} public void setId(String value){id=value;}
  public String getOwnerUsername(){return ownerUsername;} public void setOwnerUsername(String value){ownerUsername=value;}
  public String getName(){return name;} public void setName(String value){name=value;}
  public String getDescription(){return description;} public void setDescription(String value){description=value;}
  public LocalDateTime getCreatedAt(){return createdAt;} public void setCreatedAt(LocalDateTime value){createdAt=value;}
}
