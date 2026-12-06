package com.reform.platform.modules.review.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.reform.platform.modules.review.entity.ReviewDecisionEntity;
import java.sql.Timestamp;
import java.util.List;
import java.util.Map;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

/**
 * Named persistence operations for review_decisions, including explicit lock and compare-and-set
 * semantics.
 */
@Mapper
public interface ReviewDecisionMapper extends BaseMapper<ReviewDecisionEntity> {
    List<Map<String, Object>> findAssetDecisions(@Param("assetId") String assetId);

    /** Uses the entity mapping for ordinary record creation. */
    default int insertDecision(
            @Param("id") String id,
            @Param("assetId") String assetId,
            @Param("versionId") String versionId,
            @Param("decisionName") String decisionName,
            @Param("note") String note,
            @Param("decidedBy") String decidedBy,
            @Param("createdAt") Timestamp createdAt) {
        ReviewDecisionEntity entity = new ReviewDecisionEntity();
        entity.setId(id);
        entity.setAssetId(assetId);
        entity.setVersionId(versionId);
        entity.setDecisionName(decisionName);
        entity.setNote(note);
        entity.setDecidedBy(decidedBy);
        entity.setCreatedAt(createdAt);
        return insert(entity);
    }
}
