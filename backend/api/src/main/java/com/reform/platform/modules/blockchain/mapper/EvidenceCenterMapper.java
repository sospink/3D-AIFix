package com.reform.platform.modules.blockchain.mapper;

import java.sql.Timestamp;
import java.util.List;
import java.util.Map;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface EvidenceCenterMapper {
    record Stats(long total, long confirmed, long pending, long failed, long todayConfirmed) {}

    Stats stats(
            @Param("projects") List<String> projects,
            @Param("start") Timestamp start,
            @Param("end") Timestamp end);

    List<Map<String, Object>> recent(@Param("projects") List<String> projects);

    List<Map<String, Object>> transaction(
            @Param("projects") List<String> projects, @Param("hash") String hash);
}
