package com.reform.platform.modules.exhibit.service;

import com.reform.platform.common.Values;
import com.reform.platform.modules.exhibit.mapper.ExhibitStageMapper;
import org.springframework.stereotype.Component;

@Component
public class ExhibitStageGuard implements ExhibitPublishGuard {
    private final ExhibitStageMapper stages;

    public ExhibitStageGuard(ExhibitStageMapper stages) {
        this.stages = stages;
    }

    public void checkPublishable(String id) {
        if (stages.active(id) > 0) throw Values.conflict("请等待正在生成的阶段完成，或处理待对账阶段");
    }
}
