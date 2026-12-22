package com.reform.platform.modules.asset.vo;

import java.util.List;

public record AssemblyOptions(
        boolean applicable, boolean builtinReference, List<Fragment> fragments) {
    public record Fragment(String assetId, String name) {}
}
