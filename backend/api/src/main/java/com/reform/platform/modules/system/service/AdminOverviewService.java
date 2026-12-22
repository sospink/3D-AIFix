package com.reform.platform.modules.system.service;

import com.reform.platform.common.DatabaseTimes;
import com.reform.platform.common.Values;
import com.reform.platform.modules.auth.service.Access;
import com.reform.platform.modules.system.mapper.PlatformMonitorMapper;
import com.reform.platform.modules.system.vo.AdminOverviewView;
import java.lang.management.ManagementFactory;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

@Service
public class AdminOverviewService {
    private static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");
    private final PlatformMonitorMapper mapper;
    private final Access access;
    private final SystemService system;
    private final DatabaseTimes times;
    private final boolean storageConfigured;
    private final boolean authConfigured;

    public AdminOverviewService(
            PlatformMonitorMapper mapper,
            Access access,
            SystemService system,
            DatabaseTimes times,
            @Value("${app.storage.enabled:false}") boolean storageConfigured,
            @Value("${app.worker-token:}") String workerToken,
            @Value("${app.harness-token:}") String harnessToken) {
        this.mapper = mapper;
        this.access = access;
        this.system = system;
        this.times = times;
        this.storageConfigured = storageConfigured;
        this.authConfigured = workerToken.length() >= 32 && harnessToken.length() >= 32;
    }

    public AdminOverviewView get(int days, String user) {
        return get(days, user, 1, 1, 8);
    }

    public AdminOverviewView get(int days, String user, int nodePage, int attentionPage, int size) {
        access.requireAdmin(user);
        Values.size(size);
        int nodeOffset = (Values.page(nodePage) - 1) * size;
        int attentionOffset = (Values.page(attentionPage) - 1) * size;
        if (days != 7 && days != 30) throw Values.bad("监控范围仅支持近7天或近30天");
        Instant now = Instant.now();
        LocalDate today = now.atZone(ZONE).toLocalDate();
        LocalDate first = today.minusDays(days - 1L);
        long start = first.atStartOfDay(ZONE).toInstant().toEpochMilli();
        long end = today.plusDays(1).atStartOfDay(ZONE).toInstant().toEpochMilli();
        var observed =
                mapper.days(start, end).stream()
                        .collect(
                                Collectors.toMap(
                                        PlatformMonitorMapper.Day::day, Function.identity()));
        List<AdminOverviewView.Point> series = new ArrayList<>();
        for (LocalDate date = first; !date.isAfter(today); date = date.plusDays(1)) {
            var row = observed.get(date.toEpochDay());
            series.add(
                    new AdminOverviewView.Point(
                            date.toString(),
                            row == null ? null : row.cpuPercent(),
                            row == null ? null : row.memoryPercent(),
                            row == null ? null : row.storageBytes(),
                            row == null ? null : row.fileCount(),
                            row == null ? null : row.apiRequests(),
                            row == null ? null : row.apiErrors(),
                            row == null ? 0 : row.samples()));
        }
        var status = system.status();
        var resources = system.resources();
        var provider = resources.providers().get(resources.activePlannerProvider());
        boolean available = provider != null && provider.configured();
        boolean keyConfigured = available && !status.presetMode();
        boolean route =
                resources.harnessEnabled()
                        && available
                        && resources.activePlannerModel() != null
                        && !resources.activePlannerModel().isBlank();
        var nodes =
                mapper.nodes(Timestamp.from(now.minusSeconds(30)), nodeOffset, size).stream()
                        .map(
                                node ->
                                        new AdminOverviewView.Node(
                                                node.id(),
                                                List.of(
                                                                "SYSTEM_PROBE",
                                                                "ANALYZE_MODEL",
                                                                "REPAIR_MODEL",
                                                                "AGENT_PLAN",
                                                                "REFERENCE_VISION")
                                                        .stream()
                                                        .filter(node.capabilities()::contains)
                                                        .toList(),
                                                node.lastSeen().toInstant().toString()))
                        .toList();
        var accounts = mapper.accounts();
        var storage = mapper.storage();
        List<AdminOverviewView.Attention> attention = new ArrayList<>();
        if (resources.harnessEnabled() && !available)
            attention.add(
                    new AdminOverviewView.Attention(
                            "model-key",
                            "WARNING",
                            "规划模型密钥未配置",
                            "服务端模型配置",
                            null,
                            "未配置",
                            "MODELS",
                            null));
        if (resources.harnessEnabled() && !"UP".equals(status.harness()))
            attention.add(
                    new AdminOverviewView.Attention(
                            "harness-offline",
                            "WARNING",
                            "规划执行服务未连接",
                            "Harness 心跳",
                            null,
                            "未连接",
                            "MODELS",
                            null));
        if (!"UP".equals(status.worker()))
            attention.add(
                    new AdminOverviewView.Attention(
                            "worker-offline",
                            "WARNING",
                            "几何执行服务未连接",
                            "CPU Worker 心跳",
                            null,
                            "未连接",
                            "RESOURCES",
                            null));
        if (!"UP".equals(status.storage()))
            attention.add(
                    new AdminOverviewView.Attention(
                            "storage-offline",
                            "WARNING",
                            "对象存储暂不可用",
                            "存储连接检查",
                            null,
                            "未就绪",
                            "SYSTEM",
                            null));
        var since = Timestamp.from(now.minusSeconds(86400));
        int warnings = attention.size();
        long attentionTotal = warnings + mapper.accountEventCount(since);
        attention =
                new ArrayList<>(
                        attention.subList(
                                Math.min(warnings, attentionOffset),
                                Math.min(warnings, attentionOffset + size)));
        for (var event :
                mapper.accountEvents(
                        since,
                        times.isMysql(),
                        Math.max(0, attentionOffset - warnings),
                        size - attention.size())) {
            Instant at =
                    event.epoch() == null
                            ? event.createdAt().toInstant()
                            : DatabaseTimes.fromEpoch(event.epoch());
            String title =
                    switch (event.action()) {
                        case "USER_DELETED" -> "团队账号已移除";
                        case "USER_PASSWORD_RESET" -> "团队账号密码已重置";
                        default -> "账号权限或资料发生变更";
                    };
            attention.add(
                    new AdminOverviewView.Attention(
                            "audit-" + event.id(),
                            "NOTICE",
                            title,
                            event.actor() + " · " + event.resource(),
                            at.toString(),
                            "审计事件",
                            "AUDIT",
                            event.resource()));
        }
        access.requireAdmin(user);
        return new AdminOverviewView(
                days,
                ZONE.getId(),
                now.toString(),
                iso(mapper.firstSample()),
                iso(mapper.lastSample()),
                "API_HOST",
                new AdminOverviewView.Metrics(
                        mapper.activeNodes(Timestamp.from(now.minusSeconds(30))),
                        route ? 1 : 0,
                        accounts.enabledAccounts(),
                        accounts.administrators(),
                        attentionTotal),
                status,
                new AdminOverviewView.Model(
                        resources.harnessEnabled(),
                        resources.activePlannerProvider(),
                        resources.activePlannerModel(),
                        keyConfigured,
                        Boolean.TRUE.equals(resources.referenceVision().get("enabled"))),
                new AdminOverviewView.Settings(
                        storageConfigured,
                        authConfigured,
                        "RESTRICTED_ALLOWLIST",
                        resources.maxUploadBytes(),
                        storage.bytes(),
                        storage.files()),
                series,
                mapper.recent(now.minusSeconds(86400).toEpochMilli(), now.toEpochMilli()).stream()
                        .map(
                                row ->
                                        new AdminOverviewView.Point(
                                                Instant.ofEpochMilli(row.sampledAtMs())
                                                        .atZone(ZONE)
                                                        .format(
                                                                DateTimeFormatter.ofPattern(
                                                                        "yyyy-MM-dd HH:mm")),
                                                row.cpuPercent(),
                                                row.memoryPercent(),
                                                row.storageBytes(),
                                                row.fileCount(),
                                                row.apiRequests(),
                                                row.apiErrors(),
                                                1))
                        .toList(),
                nodes,
                attention,
                jvmMemory());
    }

    private static AdminOverviewView.JvmMemory jvmMemory() {
        var memory = ManagementFactory.getMemoryMXBean();
        var heap = memory.getHeapMemoryUsage();
        return new AdminOverviewView.JvmMemory(
                "API_JVM",
                heap.getUsed(),
                heap.getCommitted(),
                heap.getMax() < 0 ? null : heap.getMax(),
                memory.getNonHeapMemoryUsage().getUsed());
    }

    private static String iso(Long epoch) {
        return epoch == null ? null : Instant.ofEpochMilli(epoch).toString();
    }
}
