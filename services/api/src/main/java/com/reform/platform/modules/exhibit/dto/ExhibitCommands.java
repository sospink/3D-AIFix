package com.reform.platform.modules.exhibit.dto;

import com.reform.platform.modules.exhibit.domain.ExhibitScene;
import jakarta.validation.constraints.*;

public final class ExhibitCommands {
    private ExhibitCommands() {}

    public record Edit(
            @NotNull @Min(0) Integer revision,
            @NotBlank @Size(max = 160) String title,
            @NotBlank String motion,
            ExhibitScene scene) {}

    public record Release(
            @NotNull @Min(0) Integer revision,
            @NotNull @Min(0) Integer headRevision,
            ExhibitScene.Camera camera) {
        public Release(Integer revision, Integer headRevision) {
            this(revision, headRevision, null);
        }
    }
}
