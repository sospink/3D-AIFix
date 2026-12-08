package com.reform.platform.modules.console.service;

import com.reform.platform.common.Values;
import com.reform.platform.modules.asset.entity.AssetVersionEntity;
import com.reform.platform.modules.asset.mapper.AssetMapper;
import com.reform.platform.modules.asset.mapper.AssetVersionMapper;
import com.reform.platform.modules.auth.service.Access;
import com.reform.platform.modules.task.mapper.TaskRunMapper;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class ProjectConsoleAccess {
    private static final Pattern ID = Pattern.compile("[a-zA-Z0-9_-]{1,64}");
    private static final Pattern TASK_ID =
            Pattern.compile("(?i)[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}");
    private final Access access;
    private final TaskRunMapper tasks;
    private final AssetMapper assets;
    private final AssetVersionMapper versions;
    private final boolean enabled;

    public ProjectConsoleAccess(
            Access access,
            TaskRunMapper tasks,
            AssetMapper assets,
            AssetVersionMapper versions,
            @Value("${app.console.enabled:false}") boolean enabled) {
        this.access = access;
        this.tasks = tasks;
        this.assets = assets;
        this.versions = versions;
        this.enabled = enabled;
    }

    public record Identity(
            String username,
            String projectId,
            String projectRole,
            boolean admin,
            boolean canWrite,
            String assetId,
            String assetVersionId,
            String assetName,
            Map<String, Object> assetContext,
            List<String> taskIds) {}

    @Transactional(readOnly = true)
    public Identity resolve(String user, String project, String assetId, String versionId) {
        if (!valid(project)
                || assetId != null && !valid(assetId)
                || versionId != null && (assetId == null || !valid(versionId))) {
            throw Values.bad("项目、资产或版本标识无效");
        }
        String role = access.projectRole(project, user);
        if (!enabled)
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Agent 运行台尚未启用");
        boolean admin = access.admin(user);
        boolean canWrite = (admin || "EDITOR".equals(role)) && access.isProjectActive(project);
        String assetName = null;
        Map<String, Object> context = null;
        if (assetId != null) {
            var asset = assets.selectById(assetId);
            if (asset == null
                    || Boolean.TRUE.equals(asset.getDeleted())
                    || !project.equals(asset.getProjectId())) throw Values.missing();
            assetName = asset.getName();
            versionId = versionId != null ? versionId : asset.getCurrentVersionId();
            var version = versionId == null ? null : versions.selectById(versionId);
            if (version == null || !assetId.equals(version.getAssetId())) throw Values.missing();
            context = assetContext(version);
        }
        var taskIds =
                tasks.projectConsolePlanTasks(project).stream()
                        .filter(id -> TASK_ID.matcher(id).matches())
                        .toList();
        return new Identity(
                user, project, role, admin, canWrite, assetId, versionId, assetName, context,
                taskIds);
    }

    private static boolean valid(String id) {
        return id != null && ID.matcher(id).matches();
    }

    private static Map<String, Object> assetContext(AssetVersionEntity version) {
        var context = new LinkedHashMap<String, Object>();
        context.put("versionKind", version.getKind());
        context.put("versionStatus", version.getStatus());
        var analysis = Values.object(version.getAnalysisJson());
        var quality = Values.object(version.getQualityJson());
        var metrics = analysis.isEmpty() ? Values.object(quality.get("after")) : analysis;
        for (String field :
                List.of(
                        "faceCount",
                        "vertexCount",
                        "boundaryEdgeCount",
                        "nonManifoldEdgeCount",
                        "connectedComponents",
                        "watertight",
                        "repairable")) {
            var value = metrics.get(field);
            if (value instanceof Number || value instanceof Boolean) context.put(field, value);
        }
        var dims = Values.object(analysis.get("bounds")).get("dimensions");
        if (dims instanceof List<?> list
                && list.size() == 3
                && list.stream().allMatch(Number.class::isInstance))
            context.put("dimensionsMm", list);
        return context;
    }
}
