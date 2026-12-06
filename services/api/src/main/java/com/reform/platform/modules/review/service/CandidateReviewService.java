package com.reform.platform.modules.review.service;

import com.reform.platform.common.Values;
import com.reform.platform.modules.archive.service.ArchiveService;
import com.reform.platform.modules.asset.mapper.AssetMapper;
import com.reform.platform.modules.asset.mapper.AssetVersionMapper;
import com.reform.platform.modules.asset.service.AssetQueryService;
import com.reform.platform.modules.asset.vo.WorkflowResults.ReviewRecorded;
import com.reform.platform.modules.auth.service.Access;
import com.reform.platform.modules.review.mapper.ReviewDecisionMapper;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/** Candidate review and immutable archive creation, including atomic evidence scheduling. */
@Service
public class CandidateReviewService {
    private final AssetMapper assetMapper;
    private final AssetVersionMapper assetVersionMapper;
    private final ReviewDecisionMapper reviewDecisionMapper;
    private final Access access;
    private final AssetQueryService queries;
    private final ArchiveService archiveService;

    public CandidateReviewService(
            AssetMapper assetMapper,
            AssetVersionMapper assetVersionMapper,
            ReviewDecisionMapper reviewDecisionMapper,
            Access access,
            AssetQueryService queries,
            ArchiveService archiveService) {
        this.assetMapper = assetMapper;
        this.assetVersionMapper = assetVersionMapper;
        this.reviewDecisionMapper = reviewDecisionMapper;
        this.access = access;
        this.queries = queries;
        this.archiveService = archiveService;
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public ReviewRecorded decide(
            String assetId, String versionId, String decision, String note, String user) {
        var asset = queries.lockAsset(assetId, user);
        access.review(asset.get("projectId").toString(), user);
        if (!Set.of("ADOPT", "REJECT").contains(decision)) throw Values.bad("未知评审决定");
        if (note == null || note.isBlank() || note.length() > 2000)
            throw Values.bad("评审意见不能为空且最多2000字");
        var version = queries.versionRow(versionId);
        if (!version.get("asset_id").equals(assetId) || !version.get("kind").equals("CANDIDATE"))
            throw Values.bad("评审版本不是本资产候选");
        if (!version.get("source_version_id").equals(asset.get("currentVersionId")))
            throw Values.conflict("候选输入版本已过期");
        if (!version.get("status").equals("READY")) throw Values.conflict("候选已处理");
        Map<String, Object> quality = Values.object(version.get("quality_json"));
        if (decision.equals("ADOPT")) {
            requireAdoptableQuality(quality);
        }
        String id = id();
        reviewDecisionMapper.insertDecision(id, assetId, versionId, decision, note, user, now());
        assetVersionMapper.setVersionDecision(
                decision.equals("ADOPT") ? "ADOPTED" : "REJECTED", versionId);
        String archiveId = "";
        if (decision.equals("ADOPT")) {
            assetMapper.adoptCandidate(versionId, now(), assetId);
            archiveId = archiveService.create(asset, version, id, decision, note, user);
        } else assetMapper.markReady(now(), assetId);
        access.audit(user, "CANDIDATE_" + decision, versionId);
        return new ReviewRecorded(id, decision, archiveId);
    }

    private static void requireAdoptableQuality(Map<String, Object> quality) {
        if (!Boolean.TRUE.equals(quality.get("requiresHumanReview"))
                || !Boolean.FALSE.equals(quality.get("hasGroundTruth"))
                || !Boolean.TRUE.equals(quality.get("checksPassed"))
                || !Boolean.TRUE.equals(quality.get("observedFacesPreserved"))
                || !(quality.get("observedVerticesMaxDeltaMm") instanceof Number delta)
                || delta.doubleValue() != 0
                || !(quality.get("patchFaceCount") instanceof Number faces)
                || faces.intValue() < 1) {
            throw Values.conflict("候选未通过保留区域和补片基本检查");
        }
        if (!(quality.get("checks") instanceof List<?> checks)) {
            throw Values.conflict("候选关键质量检查未通过");
        }
        for (String required :
                Set.of(
                        "observed_geometry_preserved",
                        "boundary_reduced",
                        "nonmanifold_and_winding")) {
            if (!hasPassedCheck(checks, required)) {
                throw Values.conflict("候选关键质量检查未通过");
            }
        }
    }

    private static boolean hasPassedCheck(List<?> checks, String required) {
        for (Object check : checks) {
            if (check instanceof Map<?, ?> entry
                    && required.equals(entry.get("id"))
                    && "PASS".equals(entry.get("status"))) {
                return true;
            }
        }
        return false;
    }

    private static String id() {
        return UUID.randomUUID().toString();
    }

    private static Timestamp now() {
        return Timestamp.from(Instant.now());
    }
}
