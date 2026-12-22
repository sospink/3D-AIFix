package com.reform.platform.modules.blockchain.controller;

import com.reform.platform.common.Api;
import com.reform.platform.common.Values;
import com.reform.platform.modules.blockchain.service.ArchiveEvidenceService;
import com.reform.platform.modules.blockchain.vo.EvidenceVerificationView;
import java.security.Principal;
import java.util.Map;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/archives/{id}/evidence")
public class ArchiveEvidenceController {
    private final ArchiveEvidenceService evidence;

    public ArchiveEvidenceController(ArchiveEvidenceService evidence) {
        this.evidence = evidence;
    }

    @GetMapping
    public Object info(@PathVariable String id, Principal user) {
        return Api.data(evidence.info(id, user.getName()));
    }

    @GetMapping("/payload")
    public ResponseEntity<byte[]> payload(@PathVariable String id, Principal user) {
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_JSON)
                .cacheControl(CacheControl.noStore())
                .header(
                        HttpHeaders.CONTENT_DISPOSITION,
                        ContentDisposition.attachment()
                                .filename("reform-evidence-" + id + ".json")
                                .build()
                                .toString())
                .header("X-Content-Type-Options", "nosniff")
                .body(evidence.payload(id, user.getName()));
    }

    @PostMapping("/verify")
    public Object verify(
            @PathVariable String id, @RequestBody Map<String, Object> body, Principal user) {
        empty(body);
        return Api.data(EvidenceVerificationView.from(evidence.verify(id, user.getName())));
    }

    @PostMapping("/retry")
    public Object retry(
            @PathVariable String id, @RequestBody Map<String, Object> body, Principal user) {
        empty(body);
        return Api.data(evidence.retry(id, user.getName()));
    }

    private void empty(Map<String, Object> body) {
        if (!body.isEmpty()) throw Values.bad("此操作不接受合约、摘要或链配置参数");
    }
}
