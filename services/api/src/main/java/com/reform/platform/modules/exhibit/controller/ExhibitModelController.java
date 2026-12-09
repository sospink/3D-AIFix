package com.reform.platform.modules.exhibit.controller;

import com.reform.platform.common.Api;
import com.reform.platform.common.response.ApiResponse;
import com.reform.platform.modules.exhibit.service.ExhibitModelInventory;
import java.security.Principal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/archives")
public class ExhibitModelController {
    private final ExhibitModelInventory inventory;

    public ExhibitModelController(ExhibitModelInventory inventory) {
        this.inventory = inventory;
    }

    @GetMapping("/{archive}/model-files")
    public ApiResponse<ExhibitModelInventory.Inventory> files(
            @PathVariable String archive,
            @RequestParam(required = false) String exhibitId,
            Principal actor) {
        return Api.data(inventory.read(archive, exhibitId, actor.getName()));
    }
}
