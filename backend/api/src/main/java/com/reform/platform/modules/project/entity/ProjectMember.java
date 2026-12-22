package com.reform.platform.modules.project.entity;

import com.baomidou.mybatisplus.annotation.TableName;

/**
 * A membership is identified by both projectId and username. It intentionally has no artificial
 * single-column TableId; the owning ProjectMapper uses explicit composite-key statements.
 */
@TableName("project_members")
public record ProjectMember(String projectId, String username, String memberRole) {}
