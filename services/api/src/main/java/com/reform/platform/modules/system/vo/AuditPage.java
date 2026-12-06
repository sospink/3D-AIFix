package com.reform.platform.modules.system.vo;

import java.util.List;

public record AuditPage(List<AuditView> items, long total, int page, int size) {}
