package com.reform.platform.modules.blockchain.vo;

import java.util.Map;

/** Preserves the existing distinction: unrequested evidence has no checkedFiles field. */
public sealed interface EvidenceVerificationView {
    record NotRequested(String chainStatus, String filesStatus, String checkedAt, String message)
            implements EvidenceVerificationView {}

    record Checked(
            String chainStatus,
            String filesStatus,
            int checkedFiles,
            String checkedAt,
            String message)
            implements EvidenceVerificationView {}

    static EvidenceVerificationView from(Map<String, Object> result) {
        String chain = result.get("chainStatus").toString(),
                files = result.get("filesStatus").toString();
        String time = result.get("checkedAt").toString(),
                message = result.get("message").toString();
        if (!result.containsKey("checkedFiles"))
            return new NotRequested(chain, files, time, message);
        return new Checked(
                chain, files, ((Number) result.get("checkedFiles")).intValue(), time, message);
    }
}
