package com.reform.platform.modules.system.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.reform.platform.modules.system.entity.MonitorSample;
import java.sql.Timestamp;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface PlatformMonitorMapper extends BaseMapper<MonitorSample> {
    record Storage(long bytes, long files) {}

    record Day(
            long day,
            Double cpuPercent,
            Double memoryPercent,
            Long storageBytes,
            Long fileCount,
            long apiRequests,
            long apiErrors,
            long samples) {}

    record Node(String id, String capabilities, Timestamp lastSeen) {}

    record Recent(
            long sampledAtMs,
            Double cpuPercent,
            Double memoryPercent,
            long storageBytes,
            long fileCount,
            long apiRequests,
            long apiErrors) {}

    record Event(
            long id,
            String actor,
            String action,
            String resource,
            Timestamp createdAt,
            java.math.BigDecimal epoch) {}

    record Counts(long enabledAccounts, long administrators) {}

    Storage storage();

    Counts accounts();

    List<Day> days(@Param("start") long start, @Param("end") long end);

    List<Recent> recent(@Param("since") long since, @Param("until") long until);

    Long firstSample();

    Long lastSample();

    List<Node> nodes(
            @Param("since") Timestamp since, @Param("offset") int offset, @Param("size") int size);

    long activeNodes(@Param("since") Timestamp since);

    long accountEventCount(@Param("since") Timestamp since);

    List<Event> accountEvents(
            @Param("since") Timestamp since,
            @Param("mysql") boolean mysql,
            @Param("offset") int offset,
            @Param("size") int size);

    void deleteBefore(@Param("before") long before);
}
