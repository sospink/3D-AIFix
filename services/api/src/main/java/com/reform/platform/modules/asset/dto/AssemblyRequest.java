package com.reform.platform.modules.asset.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.UUID;

public record AssemblyRequest(
        @Pattern(regexp = "\\S+") @Size(max = 64) String fragmentAssetId,
        @NotNull UUID requestId) {}
