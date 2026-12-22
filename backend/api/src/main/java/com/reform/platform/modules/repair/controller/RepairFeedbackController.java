package com.reform.platform.modules.repair.controller;

import com.reform.platform.common.Api;
import com.reform.platform.modules.repair.dto.RepairFeedbackRequest;
import com.reform.platform.modules.repair.service.RepairFeedbackService;
import java.security.Principal;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/assets")
public class RepairFeedbackController {
    private final RepairFeedbackService feedback;

    public RepairFeedbackController(RepairFeedbackService feedback) {
        this.feedback = feedback;
    }

    @PostMapping("/{id}/repair-feedback")
    @ResponseStatus(HttpStatus.CREATED)
    public Object create(
            @PathVariable String id, @RequestBody Map<String, Object> body, Principal user) {
        return Api.data(feedback.create(id, RepairFeedbackRequest.parse(body), user.getName()));
    }
}
