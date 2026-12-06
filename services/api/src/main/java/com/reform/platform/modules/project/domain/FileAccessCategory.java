package com.reform.platform.modules.project.domain;

/** Byte-level permissions, separate from project edit/review permissions. */
public enum FileAccessCategory {
    SOURCE("原始模型"),
    WORKING("工作模型"),
    CANDIDATE("候选模型与补片"),
    REPORT("分析与质量报告"),
    REFERENCE("参考图片"),
    ARCHIVE("归档流程清单与交付包");

    private final String title;

    FileAccessCategory(String title) {
        this.title = title;
    }

    public String title() {
        return title;
    }
}
