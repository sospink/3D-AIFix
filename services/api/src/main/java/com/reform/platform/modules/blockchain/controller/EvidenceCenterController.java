package com.reform.platform.modules.blockchain.controller;

import com.reform.platform.common.Api;
import com.reform.platform.common.response.ApiResponse;
import com.reform.platform.modules.blockchain.service.EvidenceCenterService;
import java.security.Principal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/evidence-center")
public class EvidenceCenterController {
    private final EvidenceCenterService center;

    public EvidenceCenterController(EvidenceCenterService center) {
        this.center = center;
    }

    @GetMapping("/overview")
    public ApiResponse<EvidenceCenterService.Overview> overview(Principal actor) {
        return Api.data(center.overview(actor.getName()));
    }

    @GetMapping("/transactions/{hash}")
    public ApiResponse<EvidenceCenterService.Detail> transaction(
            @PathVariable String hash, Principal actor) {
        return Api.data(center.transaction(actor.getName(), hash));
    }
}
