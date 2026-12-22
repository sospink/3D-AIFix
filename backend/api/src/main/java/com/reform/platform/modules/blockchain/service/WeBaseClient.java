package com.reform.platform.modules.blockchain.service;

import static com.reform.platform.modules.blockchain.service.EvidencePayload.text;

import com.reform.platform.common.Values;
import java.math.BigInteger;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Component;

/** Narrow fixed-ABI adapter. Signing happens in WeBASE, never in the browser or this process. */
@Component
public class WeBaseClient {
    private final HttpClient http =
            HttpClient.newBuilder()
                    .connectTimeout(Duration.ofSeconds(3))
                    .followRedirects(HttpClient.Redirect.NEVER)
                    .build();
    private final List<?> abi;

    public WeBaseClient() {
        try (var input =
                getClass().getResourceAsStream("/blockchain/RepairEvidenceRegistry.abi.json")) {
            if (input == null) throw new IllegalStateException("Missing evidence ABI");
            abi = Values.JSON.readValue(input, List.class);
        } catch (java.io.IOException error) {
            throw new IllegalStateException("Invalid evidence ABI", error);
        }
    }

    public static class ChainError extends RuntimeException {
        public final String code;
        public final boolean terminal;

        public ChainError(String code, boolean terminal) {
            super(code);
            this.code = code;
            this.terminal = terminal;
        }
    }

    public record ChainRecord(
            boolean exists,
            String assetKey,
            String sourceHash,
            String resultHash,
            String evidenceHash,
            String recorder,
            long recordedAt,
            long recordedBlock) {}

    public void validateTarget(Map<String, Object> target) {
        var version =
                Values.object(get(target, "/" + target.get("group_id") + "/web3/clientVersion"));
        if (!text(target.get("chain_id")).equals(text(version.get("Chain Id"))))
            throw new ChainError("CHAIN_ID_MISMATCH", true);
        if (!"0".equals(text(get(target, "/encrypt"))))
            throw new ChainError("UNSUPPORTED_CHAIN_CRYPTO", true);
    }

    public ChainRecord read(Map<String, Object> row) {
        Object response = invoke(row, "getEvidence", List.of("0x" + row.get("archive_key")));
        Object raw = response;
        if (response instanceof Map<?, ?> map) {
            if (map.get("data") instanceof List<?>) raw = map.get("data");
            else if (map.get("output") instanceof List<?>) raw = map.get("output");
        }
        if (!(raw instanceof List<?> values) || values.size() != 8)
            throw new ChainError("CHAIN_QUERY_INVALID", false);
        Object flag = values.get(0);
        if (!Boolean.TRUE.equals(flag)
                && !Boolean.FALSE.equals(flag)
                && !"true".equals(flag)
                && !"false".equals(flag)) throw new ChainError("CHAIN_QUERY_INVALID", false);
        boolean exists = Boolean.TRUE.equals(flag) || "true".equals(flag);
        return new ChainRecord(
                exists,
                hex(values.get(1), 64),
                hex(values.get(2), 64),
                hex(values.get(3), 64),
                hex(values.get(4), 64),
                "0x" + hex(values.get(5), 40),
                number(values.get(6)),
                number(values.get(7)));
    }

    public Map<String, Object> submit(Map<String, Object> row) {
        var args =
                List.of(
                        "0x" + row.get("archive_key"),
                        "0x" + row.get("asset_key"),
                        "0x" + row.get("source_hash"),
                        "0x" + row.get("result_hash"),
                        "0x" + row.get("evidence_hash"));
        var receipt = Values.object(invoke(row, "recordEvidence", args));
        if (!receipt.containsKey("transactionHash"))
            throw new ChainError("TRANSACTION_RESULT_UNKNOWN", false);
        return receipt;
    }

    public Map<String, Object> receipt(Map<String, Object> row, String hash) {
        if (!hash.matches("0x[0-9a-fA-F]{64}")) throw new ChainError("RECEIPT_INVALID", true);
        return Values.object(
                get(row, "/" + row.get("group_id") + "/web3/transactionReceipt/" + hash));
    }

    public long blockHeight(Map<String, Object> target) {
        return number(get(target, "/" + target.get("group_id") + "/web3/blockNumber"));
    }

    public Map<String, Object> recoverReceipt(Map<String, Object> row, long block) {
        return recoverReceipt(row, block, () -> {});
    }

    public Map<String, Object> recoverReceipt(
            Map<String, Object> row, long block, Runnable heartbeat) {
        // The contract stores the original block, so timeout recovery never scans chain history.
        for (int start = 0; start < 10000; start += 100) {
            heartbeat.run();
            Object raw =
                    get(
                            row,
                            "/"
                                    + row.get("group_id")
                                    + "/web3/transReceipt/batchByNumber/"
                                    + block
                                    + "?start="
                                    + start
                                    + "&count=100");
            if (!(raw instanceof List<?> list))
                throw new ChainError("RECEIPT_QUERY_INVALID", false);
            for (Object item : list) {
                var receipt = Values.object(item);
                if (eventMatches(row, receipt)) return receipt;
            }
            if (list.size() < 100) break;
        }
        throw new ChainError("RECEIPT_NOT_AVAILABLE", false);
    }

    public void validateReceipt(Map<String, Object> row, Map<String, Object> receipt) {
        if (number(receipt.get("status")) != 0) throw new ChainError("TRANSACTION_REVERTED", true);
        if (!text(receipt.get("to")).equalsIgnoreCase(text(row.get("contract_address")))
                || !text(receipt.get("from")).equalsIgnoreCase(text(row.get("signer_address")))
                || !eventMatches(row, receipt)) throw new ChainError("RECEIPT_MISMATCH", true);
        if (!text(receipt.get("transactionHash")).matches("0x[0-9a-fA-F]{64}"))
            throw new ChainError("RECEIPT_INVALID", true);
    }

    public boolean eventMatches(Map<String, Object> row, Map<String, Object> receipt) {
        if (!(receipt.get("logs") instanceof List<?> logs)) return false;
        for (Object raw : logs) {
            var log = Values.object(raw);
            if (!text(log.get("address")).equalsIgnoreCase(text(row.get("contract_address"))))
                continue;
            if (!(log.get("topics") instanceof List<?> topics) || topics.size() != 3) continue;
            if (!"0x29f5c1da31ebf9d18cc307d49985073dfa7b2ac7a9b39347cc13cb7af1313e3f"
                    .equalsIgnoreCase(text(topics.get(0)))) continue;
            if (!text(topics.get(1)).equalsIgnoreCase("0x" + row.get("archive_key"))
                    || !text(topics.get(2)).equalsIgnoreCase("0x" + row.get("asset_key"))) continue;
            String data = text(log.get("data")).replaceFirst("^0x", "");
            if (data.length() != 64 * 6) continue;
            // The event carries source/result/evidence hashes, writer and chain time/block.
            if (data.substring(0, 64).equalsIgnoreCase(text(row.get("source_hash")))
                    && data.substring(64, 128).equalsIgnoreCase(text(row.get("result_hash")))
                    && data.substring(128, 192).equalsIgnoreCase(text(row.get("evidence_hash")))
                    && ("0x" + data.substring(192 + 24, 256))
                            .equalsIgnoreCase(text(row.get("signer_address")))) return true;
        }
        return false;
    }

    public boolean matches(Map<String, Object> row, ChainRecord chain) {
        return chain.exists()
                && chain.assetKey().equals(text(row.get("asset_key")))
                && chain.sourceHash().equals(text(row.get("source_hash")))
                && chain.resultHash().equals(text(row.get("result_hash")))
                && chain.evidenceHash().equals(text(row.get("evidence_hash")))
                && chain.recorder().equalsIgnoreCase(text(row.get("signer_address")));
    }

    private Object invoke(Map<String, Object> row, String function, List<String> parameters) {
        return request(
                row,
                "/trans/handle",
                Map.of(
                        "groupId",
                        row.get("group_id"),
                        "user",
                        row.get("signer_address"),
                        "contractName",
                        "RepairEvidenceRegistry",
                        "contractAddress",
                        row.get("contract_address"),
                        "contractAbi",
                        abi,
                        "funcName",
                        function,
                        "funcParam",
                        parameters,
                        "useCns",
                        false,
                        "useAes",
                        false));
    }

    private Object get(Map<String, Object> row, String path) {
        return request(row, path, null);
    }

    private Object request(Map<String, Object> row, String path, Object body) {
        try {
            var builder =
                    HttpRequest.newBuilder(URI.create(text(row.get("front_url")) + path))
                            .timeout(Duration.ofSeconds(15))
                            .header("Accept", "application/json");
            if (body == null) builder.GET();
            else
                builder.header("Content-Type", "application/json")
                        .POST(HttpRequest.BodyPublishers.ofString(Values.encode(body)));
            var response = http.send(builder.build(), HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200)
                throw new ChainError(
                        "WEBASE_HTTP_" + response.statusCode(),
                        response.statusCode() == 401 || response.statusCode() == 403);
            Object result = Values.JSON.readValue(response.body(), Object.class);
            if (result instanceof Map<?, ?> map
                    && map.containsKey("code")
                    && !"0".equals(text(map.get("code"))))
                // An application error may represent a node/signing timeout after a
                // transaction was accepted. Reconcile before a bounded retry.
                throw new ChainError("WEBASE_REJECTED", false);
            return result;
        } catch (ChainError error) {
            throw error;
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw new ChainError("WEBASE_UNAVAILABLE", false);
        } catch (Exception error) {
            throw new ChainError("WEBASE_UNAVAILABLE", false);
        }
    }

    static String hex(Object raw, int length) {
        String encoded = text(raw), value;
        try {
            value =
                    encoded.startsWith("base64://")
                            ? java.util.HexFormat.of()
                                    .formatHex(
                                            java.util.Base64.getDecoder()
                                                    .decode(encoded.substring(9)))
                            : encoded.replaceFirst("^0x", "").toLowerCase(java.util.Locale.ROOT);
        } catch (IllegalArgumentException error) {
            throw new ChainError("CHAIN_QUERY_INVALID", false);
        }
        if (!value.matches("[0-9a-f]{" + length + "}"))
            throw new ChainError("CHAIN_QUERY_INVALID", false);
        return value;
    }

    static long number(Object value) {
        try {
            String raw = text(value);
            if (raw.isBlank()) throw new NumberFormatException();
            long result =
                    (raw.startsWith("0x")
                                    ? new BigInteger(raw.substring(2), 16)
                                    : new BigInteger(raw))
                            .longValueExact();
            if (result < 0) throw new NumberFormatException();
            return result;
        } catch (RuntimeException error) {
            throw new ChainError("CHAIN_NUMBER_INVALID", false);
        }
    }
}
