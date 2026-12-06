package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;

import com.reform.platform.common.Values;
import com.reform.platform.modules.blockchain.service.WeBaseClient;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** Real HTTP calls to an isolated local fixture; no external chain or private keys. */
class WeBaseClientTest {
    static final String SIGNER = "0x" + "2".repeat(40),
            CONTRACT = "0x" + "1".repeat(40),
            TX = "0x" + "a".repeat(64);
    static final String TOPIC =
            "0x29f5c1da31ebf9d18cc307d49985073dfa7b2ac7a9b39347cc13cb7af1313e3f";
    HttpServer server;
    WeBaseClient client;
    Map<String, Object> row;
    Object reply;
    int httpStatus = 200;
    final List<Map<String, Object>> calls = new ArrayList<>();
    final AtomicInteger receiptReads = new AtomicInteger();

    @BeforeEach
    void setup() throws Exception {
        client = new WeBaseClient();
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext(
                "/",
                exchange -> {
                    Object result = reply;
                    if (exchange.getRequestURI().getPath().endsWith("/clientVersion"))
                        result = Map.of("Chain Id", "1");
                    else if (exchange.getRequestURI().getPath().equals("/encrypt")) result = 0;
                    else if (exchange.getRequestURI().getPath().equals("/trans/handle"))
                        calls.add(
                                Values.object(
                                        new String(
                                                exchange.getRequestBody().readAllBytes(),
                                                StandardCharsets.UTF_8)));
                    else receiptReads.incrementAndGet();
                    byte[] bytes = Values.encode(result).getBytes(StandardCharsets.UTF_8);
                    exchange.getResponseHeaders().add("Content-Type", "application/json");
                    exchange.sendResponseHeaders(httpStatus, bytes.length);
                    try (var out = exchange.getResponseBody()) {
                        out.write(bytes);
                    }
                });
        server.start();
        row =
                new LinkedHashMap<>(
                        Map.of(
                                "front_url",
                                "http://127.0.0.1:" + server.getAddress().getPort(),
                                "group_id",
                                1,
                                "chain_id",
                                1,
                                "contract_address",
                                CONTRACT,
                                "signer_address",
                                SIGNER,
                                "archive_key",
                                "3".repeat(64),
                                "asset_key",
                                "4".repeat(64),
                                "source_hash",
                                "5".repeat(64),
                                "result_hash",
                                "6".repeat(64),
                                "evidence_hash",
                                "7".repeat(64)));
    }

    @AfterEach
    void close() {
        server.stop(0);
    }

    List<Object> viewValues() {
        return List.of(
                true,
                "0x" + row.get("asset_key"),
                "0x" + row.get("source_hash"),
                "0x" + row.get("result_hash"),
                "0x" + row.get("evidence_hash"),
                SIGNER,
                "1700000000000",
                "0x2");
    }

    String word(long number) {
        return String.format("%064x", number);
    }

    Map<String, Object> receipt() {
        String data =
                "0x"
                        + row.get("source_hash")
                        + row.get("result_hash")
                        + row.get("evidence_hash")
                        + "0".repeat(24)
                        + SIGNER.substring(2)
                        + word(1700000000000L)
                        + word(2);
        return Map.of(
                "transactionHash",
                TX,
                "status",
                "0x0",
                "to",
                CONTRACT,
                "from",
                SIGNER,
                "blockNumber",
                "0x2",
                "logs",
                List.of(
                        Map.of(
                                "address",
                                CONTRACT,
                                "topics",
                                List.of(
                                        TOPIC,
                                        "0x" + row.get("archive_key"),
                                        "0x" + row.get("asset_key")),
                                "data",
                                data)));
    }

    @Test
    void decodesViewTupleAndSendsOnlyFixedAbiAndTarget() {
        reply = viewValues();
        client.validateTarget(row);
        var result = client.read(row);
        assertTrue(client.matches(row, result));
        assertEquals(2, result.recordedBlock());
        assertEquals(1700000000000L, result.recordedAt());
        var sent = calls.getFirst();
        assertEquals("getEvidence", sent.get("funcName"));
        assertEquals(SIGNER, sent.get("user"));
        assertEquals(CONTRACT, sent.get("contractAddress"));
        assertEquals(List.of("0x" + row.get("archive_key")), sent.get("funcParam"));
        assertTrue(sent.get("contractAbi") instanceof List<?>);
        assertEquals(false, sent.get("useCns"));
        reply = Map.of("output", viewValues());
        assertTrue(client.read(row).exists());
        reply = Map.of("data", viewValues());
        assertTrue(client.read(row).exists());
    }

    @Test
    void acceptsStringEncodedBooleansAndRejectsMalformedTupleBeforeAnyWrite() {
        var values = new ArrayList<>(viewValues());
        values.set(0, "true");
        reply = values;
        assertTrue(client.read(row).exists());
        values.set(0, "false");
        reply = values;
        assertFalse(client.read(row).exists());
        values.set(0, "definitely-not-a-boolean");
        reply = values;
        assertEquals(
                "CHAIN_QUERY_INVALID",
                assertThrows(WeBaseClient.ChainError.class, () -> client.read(row)).code);
        reply = List.of(true);
        assertEquals(
                "CHAIN_QUERY_INVALID",
                assertThrows(WeBaseClient.ChainError.class, () -> client.read(row)).code);
        assertTrue(calls.stream().allMatch(call -> call.get("funcName").equals("getEvidence")));
    }

    @Test
    void decodesFiscoBase64Bytes32AndRejectsWrongLengthInsteadOfTreatingItAsMissing() {
        var values = new ArrayList<>(viewValues());
        for (int i = 1; i <= 4; i++) {
            var raw = values.get(i).toString().substring(2);
            values.set(
                    i,
                    "base64://"
                            + java.util.Base64.getEncoder()
                                    .encodeToString(java.util.HexFormat.of().parseHex(raw)));
        }
        values.set(0, "true");
        reply = values;
        assertTrue(client.matches(row, client.read(row)));
        values.set(0, "false");
        values.set(1, "base64://" + java.util.Base64.getEncoder().encodeToString(new byte[32]));
        reply = values;
        assertFalse(client.read(row).exists());
        values.set(1, "base64://" + java.util.Base64.getEncoder().encodeToString(new byte[31]));
        reply = values;
        assertEquals(
                "CHAIN_QUERY_INVALID",
                assertThrows(WeBaseClient.ChainError.class, () -> client.read(row)).code);
    }

    @Test
    void validatesSuccessfulEventReceiptAndRejectsRevertsOrWrongEvidence() {
        var valid = receipt();
        client.validateReceipt(row, valid);
        assertTrue(client.eventMatches(row, valid));
        var reverted = new LinkedHashMap<>(valid);
        reverted.put("status", "0x16");
        assertEquals(
                "TRANSACTION_REVERTED",
                assertThrows(
                                WeBaseClient.ChainError.class,
                                () -> client.validateReceipt(row, reverted))
                        .code);
        var wrongTarget = new LinkedHashMap<>(valid);
        wrongTarget.put("to", SIGNER);
        assertEquals(
                "RECEIPT_MISMATCH",
                assertThrows(
                                WeBaseClient.ChainError.class,
                                () -> client.validateReceipt(row, wrongTarget))
                        .code);
        var wrongHash = new LinkedHashMap<>(row);
        wrongHash.put("evidence_hash", "f".repeat(64));
        assertFalse(client.eventMatches(wrongHash, valid));
        assertThrows(WeBaseClient.ChainError.class, () -> client.validateReceipt(wrongHash, valid));
        var wrongSignature = new LinkedHashMap<>(valid);
        var log = new LinkedHashMap<>(Values.object(((List<?>) valid.get("logs")).getFirst()));
        log.put(
                "topics",
                List.of(
                        "0x" + "0".repeat(64),
                        "0x" + row.get("archive_key"),
                        "0x" + row.get("asset_key")));
        wrongSignature.put("logs", List.of(log));
        assertFalse(client.eventMatches(row, wrongSignature));
    }

    @Test
    void recoversOriginalReceiptFromOnlyTheRecordedBlockAndKeepsSubmissionParametersBound() {
        reply = List.of(receipt());
        var recovered = client.recoverReceipt(row, 2);
        assertEquals(TX, recovered.get("transactionHash"));
        assertEquals(1, receiptReads.get());
        reply = receipt();
        assertEquals(TX, client.submit(row).get("transactionHash"));
        var sent = calls.getFirst();
        assertEquals("recordEvidence", sent.get("funcName"));
        assertEquals(
                List.of(
                        "0x" + row.get("archive_key"),
                        "0x" + row.get("asset_key"),
                        "0x" + row.get("source_hash"),
                        "0x" + row.get("result_hash"),
                        "0x" + row.get("evidence_hash")),
                sent.get("funcParam"));
    }

    @Test
    void errorsAreBoundedAndDoNotExposeRawServerMessages() {
        reply = Map.of("code", 100, "message", "sensitive fixture details");
        var rejected = assertThrows(WeBaseClient.ChainError.class, () -> client.read(row));
        assertEquals("WEBASE_REJECTED", rejected.code);
        assertFalse(rejected.terminal);
        assertFalse(rejected.getMessage().contains("fixture"));
        reply = Map.of();
        httpStatus = 503;
        var unavailable = assertThrows(WeBaseClient.ChainError.class, () -> client.read(row));
        assertEquals("WEBASE_HTTP_503", unavailable.code);
        assertFalse(unavailable.terminal);
        httpStatus = 403;
        assertTrue(assertThrows(WeBaseClient.ChainError.class, () -> client.read(row)).terminal);
    }
}
