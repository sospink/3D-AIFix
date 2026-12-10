package com.reform.platform.modules.blockchain.service;

import com.reform.platform.common.Values;
import com.reform.platform.modules.blockchain.mapper.EvidenceCenterMapper;
import com.reform.platform.modules.project.domain.FileAccessCategory;
import com.reform.platform.modules.project.service.DownloadPolicyService;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import org.springframework.stereotype.Service;

@Service
public class EvidenceCenterService {
    private final EvidenceCenterMapper mapper;
    private final DownloadPolicyService policies;
    private final EvidenceSettings settings;
    private final ArchiveEvidenceService archives;
    private final WeBaseClient chain;

    public EvidenceCenterService(
            EvidenceCenterMapper mapper,
            DownloadPolicyService policies,
            EvidenceSettings settings,
            ArchiveEvidenceService archives,
            WeBaseClient chain) {
        this.mapper = mapper;
        this.policies = policies;
        this.settings = settings;
        this.archives = archives;
        this.chain = chain;
    }

    public record Chain(int chainId, int groupId, Long height, String status) {}

    public record Record(
            String archiveId,
            String projectId,
            String assetId,
            String versionId,
            String assetName,
            String projectName,
            String transactionHash,
            Long blockNumber,
            Instant confirmedAt,
            String status,
            Instant createdAt,
            String previewFileId,
            String coverUrl) {}

    public record Overview(EvidenceCenterMapper.Stats stats, Chain chain, List<Record> recent) {}

    public record Detail(
            Record record,
            Map<String, Object> evidence,
            Map<String, Object> receipt,
            String receiptStatus) {}

    public Overview overview(String actor) {
        List<String> projects = policies.readableProjects(actor, FileAccessCategory.ARCHIVE);
        var zone = ZoneId.of("Asia/Shanghai");
        var day = LocalDate.now(zone);
        var stats =
                projects.isEmpty()
                        ? new EvidenceCenterMapper.Stats(0, 0, 0, 0, 0)
                        : mapper.stats(
                                projects,
                                Timestamp.from(day.atStartOfDay(zone).toInstant()),
                                Timestamp.from(day.plusDays(1).atStartOfDay(zone).toInstant()));
        var recent =
                projects.isEmpty()
                        ? List.<Record>of()
                        : mapper.recent(projects).stream().map(row -> record(row, false)).toList();
        Long height = null;
        String status = "DISABLED";
        if (settings.enabled()) {
            try {
                var target =
                        Map.<String, Object>of(
                                "front_url",
                                settings.frontUrl(),
                                "chain_id",
                                settings.chainId(),
                                "group_id",
                                settings.groupId());
                chain.validateTarget(target);
                height = chain.blockHeight(target);
                status = "ONLINE";
            } catch (WeBaseClient.ChainError ex) {
                status = "UNAVAILABLE";
            }
        }
        return new Overview(
                stats, new Chain(settings.chainId(), settings.groupId(), height, status), recent);
    }

    public Detail transaction(String actor, String hash) {
        if (hash == null || !hash.matches("0[xX][a-fA-F0-9]{64}"))
            throw Values.bad("请输入 0x 开头的 64 位十六进制交易哈希");
        var projects = policies.readableProjects(actor, FileAccessCategory.ARCHIVE);
        if (projects.isEmpty()) throw Values.missing();
        var rows = mapper.transaction(projects, hash.toLowerCase(Locale.ROOT));
        if (rows.isEmpty()) throw Values.missing();
        if (rows.size() != 1) throw Values.conflict("该交易在多个可读归档中出现，请从归档中心分别核验");
        var row = rows.getFirst();
        var evidence = archives.info(row.get("archive_id").toString(), actor);
        var policy =
                Values.object(
                        policies.get(row.get("project_id").toString(), actor).get("effective"));
        if (!Boolean.TRUE.equals(policy.get("ARCHIVE"))) throw Values.missing();
        var record = record(row, Boolean.TRUE.equals(policy.get("CANDIDATE")));
        if (!settings.enabled()) return new Detail(record, evidence, null, "DISABLED");
        try {
            chain.validateTarget(row);
            var receipt = chain.receipt(row, record.transactionHash());
            if (!record.transactionHash()
                    .equalsIgnoreCase(Objects.toString(receipt.get("transactionHash"), "")))
                return new Detail(record, evidence, null, "MISMATCH");
            chain.validateReceipt(row, receipt);
            return new Detail(record, evidence, publicReceipt(receipt), "AVAILABLE");
        } catch (WeBaseClient.ChainError ex) {
            return new Detail(record, evidence, null, ex.terminal ? "MISMATCH" : "UNAVAILABLE");
        }
    }

    private static Map<String, Object> publicReceipt(Map<String, Object> raw) {
        var publicFields = new LinkedHashMap<String, Object>();
        for (String key :
                List.of(
                        "transactionHash",
                        "blockHash",
                        "blockNumber",
                        "transactionIndex",
                        "from",
                        "to",
                        "status",
                        "gasUsed",
                        "cumulativeGasUsed",
                        "contractAddress")) {
            Object value = raw.get(key);
            if (value instanceof Number
                    || value instanceof String text && text.matches("(?i)(?:0x)?[0-9a-f]{1,128}"))
                publicFields.put(key, value);
        }
        return publicFields;
    }

    private static Record record(Map<String, Object> row, boolean preview) {
        String cover =
                preview && row.get("cover_file_id") != null
                        ? "/api/v1/exhibits/"
                                + row.get("exhibit_id")
                                + "/files/"
                                + row.get("cover_file_id")
                                + "/content"
                        : null;
        return new Record(
                text(row, "archive_id"),
                text(row, "project_id"),
                text(row, "asset_id"),
                text(row, "version_id"),
                text(row, "asset_name"),
                text(row, "project_name"),
                text(row, "transaction_hash"),
                row.get("block_number") instanceof Number n ? n.longValue() : null,
                time(row.get("recorded_at")),
                text(row, "status"),
                time(row.get("created_at")),
                preview ? text(row, "preview_id") : null,
                cover);
    }

    private static String text(Map<String, Object> row, String key) {
        return Objects.toString(row.get(key), null);
    }

    private static Instant time(Object value) {
        if (value instanceof Timestamp t) return t.toInstant();
        if (value instanceof LocalDateTime t) return t.atZone(ZoneId.systemDefault()).toInstant();
        return value instanceof Instant i ? i : null;
    }
}
