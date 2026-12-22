package com.reform.platform.modules.blockchain.service;

import java.net.URI;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
public record EvidenceSettings(
        boolean enabled,
        String frontUrl,
        int chainId,
        int groupId,
        String contractAddress,
        String signerAddress) {
    public EvidenceSettings(
            @Value("${app.blockchain.enabled:false}") boolean enabled,
            @Value("${app.blockchain.front-url:}") String frontUrl,
            @Value("${app.blockchain.chain-id:1}") int chainId,
            @Value("${app.blockchain.group-id:1}") int groupId,
            @Value("${app.blockchain.contract-address:}") String contractAddress,
            @Value("${app.blockchain.signer-address:}") String signerAddress) {
        this.enabled = enabled;
        this.frontUrl = frontUrl.replaceAll("/+$", "");
        this.chainId = chainId;
        this.groupId = groupId;
        this.contractAddress = contractAddress.toLowerCase(java.util.Locale.ROOT);
        this.signerAddress = signerAddress.toLowerCase(java.util.Locale.ROOT);
        if (enabled
                && !configured(
                        this.frontUrl, chainId, groupId, this.contractAddress, this.signerAddress))
            throw new IllegalArgumentException(
                    "Enabled blockchain evidence requires a valid endpoint, group, chain and addresses");
    }

    static boolean configured(String url, int chain, int group, String contract, String signer) {
        try {
            var uri = URI.create(url);
            return java.util.Set.of("http", "https").contains(uri.getScheme())
                    && uri.getHost() != null
                    && uri.getUserInfo() == null
                    && uri.getQuery() == null
                    && uri.getFragment() == null
                    && chain > 0
                    && group > 0
                    && address(contract)
                    && address(signer);
        } catch (RuntimeException error) {
            return false;
        }
    }

    static boolean address(String value) {
        return value != null
                && value.matches("0x[0-9a-fA-F]{40}")
                && !value.equals("0x" + "0".repeat(40));
    }
}
