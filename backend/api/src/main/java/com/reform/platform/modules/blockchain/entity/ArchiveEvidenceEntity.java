package com.reform.platform.modules.blockchain.entity;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import java.sql.Timestamp;

@TableName("archive_blockchain_evidence")
public class ArchiveEvidenceEntity {
    @TableId public String archiveId;
    public String projectId;
    public String assetId;
    public String archiveKey;
    public String assetKey;
    public String sourceHash;
    public String resultHash;
    public String evidenceHash;
    public String payloadJson;
    public Integer chainId;
    public Integer groupId;
    public String frontUrl;
    public String contractAddress;
    public String signerAddress;
    public String status;
    public Integer attempts;
    public Timestamp nextAttemptAt;
    public String leaseToken;
    public Timestamp leaseUntil;
    public String transactionHash;
    public Long blockNumber;
    public Timestamp recordedAt;
    public String receiptJson;
    public String errorCode;
    public String errorMessage;
    public Timestamp verifiedAt;
    public Timestamp createdAt;
    public Timestamp updatedAt;
}
