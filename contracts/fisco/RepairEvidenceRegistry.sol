// SPDX-License-Identifier: MIT
pragma solidity 0.6.10;

/**
 * Append-only commitments to human-adopted repair archives.
 * Hashes are supplied by the application; the contract does not inspect files
 * or certify restoration quality. Models and private archive text stay off-chain.
 */
contract RepairEvidenceRegistry {
    address public writer;

    struct Evidence {
        bool exists;
        bytes32 assetKey;
        bytes32 sourceHash;
        bytes32 resultHash;
        bytes32 evidenceHash;
        address recorder;
        uint256 recordedAt;
        uint256 recordedBlock;
    }

    mapping(bytes32 => Evidence) private records;

    event EvidenceRecorded(
        bytes32 indexed archiveKey,
        bytes32 indexed assetKey,
        bytes32 sourceHash,
        bytes32 resultHash,
        bytes32 evidenceHash,
        address recorder,
        uint256 recordedAt,
        uint256 recordedBlock
    );

    constructor() public {
        writer = msg.sender;
    }

    /**
     * Returns true only for a new record. Repeating identical content is a no-op;
     * a conflicting commitment never overwrites the original record.
     */
    function recordEvidence(
        bytes32 archiveKey,
        bytes32 assetKey,
        bytes32 sourceHash,
        bytes32 resultHash,
        bytes32 evidenceHash
    ) external returns (bool) {
        require(msg.sender == writer, "WRITER_ONLY");
        require(
            archiveKey != bytes32(0) &&
            assetKey != bytes32(0) &&
            sourceHash != bytes32(0) &&
            resultHash != bytes32(0) &&
            evidenceHash != bytes32(0),
            "ZERO_FIELD"
        );

        Evidence storage existing = records[archiveKey];
        if (existing.exists) {
            require(
                existing.assetKey == assetKey &&
                existing.sourceHash == sourceHash &&
                existing.resultHash == resultHash &&
                existing.evidenceHash == evidenceHash,
                "EVIDENCE_CONFLICT"
            );
            return false;
        }

        records[archiveKey] = Evidence(
            true, assetKey, sourceHash, resultHash, evidenceHash,
            msg.sender, block.timestamp, block.number
        );
        emit EvidenceRecorded(
            archiveKey, assetKey, sourceHash, resultHash, evidenceHash,
            msg.sender, block.timestamp, block.number
        );
        return true;
    }

    function getEvidence(bytes32 archiveKey)
        external
        view
        returns (
            bool exists,
            bytes32 assetKey,
            bytes32 sourceHash,
            bytes32 resultHash,
            bytes32 evidenceHash,
            address recorder,
            uint256 recordedAt,
            uint256 recordedBlock
        )
    {
        Evidence storage evidence = records[archiveKey];
        return (
            evidence.exists, evidence.assetKey, evidence.sourceHash,
            evidence.resultHash, evidence.evidenceHash, evidence.recorder,
            evidence.recordedAt, evidence.recordedBlock
        );
    }
}
