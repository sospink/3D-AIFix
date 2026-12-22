package com.reform.platform.modules.agent.controller;

import com.reform.platform.common.Api;
import com.reform.platform.common.response.ApiResponse;
import com.reform.platform.modules.agent.dto.AgentPlanRequest;
import com.reform.platform.modules.agent.service.AgentPlanService;
import com.reform.platform.modules.agent.vo.AgentPlanResponse;
import jakarta.validation.Valid;
import java.security.Principal;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/agent/plans")
public class AgentController {
    private final AgentPlanService plans;

    public AgentController(AgentPlanService plans) {
        this.plans = plans;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public ApiResponse<AgentPlanResponse> create(
            @Valid @RequestBody AgentPlanRequest input, Principal user) {
        return Api.data(plans.create(input, user.getName()));
    }
}
