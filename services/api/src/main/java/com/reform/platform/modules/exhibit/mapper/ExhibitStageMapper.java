package com.reform.platform.modules.exhibit.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.reform.platform.modules.exhibit.entity.ExhibitStage;
import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface ExhibitStageMapper extends BaseMapper<ExhibitStage> {
    Integer lockGate();

    ExhibitStage lock(String id);

    ExhibitStage existing(@Param("versionId") String versionId, @Param("key") String key);

    List<ExhibitStage> history(String versionId);

    int active(String versionId);

    int occupied();

    int failUnsubmittedWhenDisabled(Instant now);

    int admittedSince(@Param("from") Instant from, @Param("actor") String actor);

    ExhibitStage next(
            @Param("now") Instant now,
            @Param("merge") boolean merge,
            @Param("admit") boolean admit);

    int persist(ExhibitStage stage);
}
