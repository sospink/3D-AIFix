package com.reform.platform.modules.user.vo;

import java.util.List;

public record UserPage(List<UserView> items, long total, int page, int size) {}
