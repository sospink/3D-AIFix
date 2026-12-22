package com.reform.platform.modules.blockchain.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.reform.platform.modules.blockchain.entity.ArchiveEvidenceEntity;
import java.sql.Timestamp;
import java.util.List;
import java.util.Map;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface ArchiveEvidenceMapper extends BaseMapper<ArchiveEvidenceEntity> {
    List<Map<String, Object>> archive(@Param("id") String id);

    List<Map<String, Object>> evidence(@Param("id") String id, @Param("lock") boolean lock);

    int resetFailed(@Param("now") Timestamp now, @Param("id") String id);

    int markVerified(@Param("now") Timestamp now, @Param("id") String id);

    int countVisionApplications(@Param("id") String id);

    List<Map<String, Object>> referenceFile(
            @Param("id") String id, @Param("asset") String asset, @Param("version") String version);

    List<Map<String, Object>> modelFile(
            @Param("id") String id,
            @Param("asset") String asset,
            @Param("version") String version,
            @Param("role") String role);

    int recoverExpired(@Param("now") Timestamp now);

    List<Map<String, Object>> lockNext(@Param("now") Timestamp now);

    int claim(
            @Param("lease") String lease,
            @Param("until") Timestamp until,
            @Param("now") Timestamp now,
            @Param("id") String id);

    int saveTransaction(
            @Param("transaction") String transaction,
            @Param("now") Timestamp now,
            @Param("id") String id,
            @Param("lease") String lease);

    int renew(
            @Param("until") Timestamp until,
            @Param("now") Timestamp now,
            @Param("id") String id,
            @Param("lease") String lease);

    int confirm(
            @Param("transaction") String transaction,
            @Param("block") long block,
            @Param("recorded") Timestamp recorded,
            @Param("receipt") String receipt,
            @Param("now") Timestamp now,
            @Param("id") String id,
            @Param("lease") String lease);

    int fail(
            @Param("status") String status,
            @Param("next") Timestamp next,
            @Param("code") String code,
            @Param("message") String message,
            @Param("now") Timestamp now,
            @Param("id") String id,
            @Param("lease") String lease);
}
