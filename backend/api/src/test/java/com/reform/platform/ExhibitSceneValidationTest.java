package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;

import com.reform.platform.modules.exhibit.domain.ExhibitScene;
import com.reform.platform.modules.exhibit.domain.ExhibitScene.Prop;
import java.util.Collections;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

class ExhibitSceneValidationTest {
    private ExhibitScene courtyard(List<Prop> props) {
        return new ExhibitScene(
                "庭院", "#223344", "#aabbcc", "#ddeeff", 0.5, props, null, null, null);
    }

    @Test
    void checksRotatedFootprintNotJustObjectOrigin() {
        var bench = new Prop("bench", 1.6, 0d, 0.4, 0.8, 3.2, 90d, "#888888");
        assertThrows(
                ResponseStatusException.class,
                () -> ExhibitScene.validate(courtyard(List.of(bench))));
    }

    @Test
    void limitsFloatsAndSceneBudgetButAllowsShallowWater() {
        var water = new Prop("puddle", 0d, 0d, 2d, 0.01, 2d, 0d, "#bbbbbb");
        assertDoesNotThrow(() -> ExhibitScene.validate(courtyard(List.of(water))));
        assertThrows(
                ResponseStatusException.class,
                () -> ExhibitScene.validate(courtyard(Collections.nCopies(49, water))));
        assertThrows(
                ResponseStatusException.class, () -> ExhibitScene.validate(courtyard(List.of())));
        var bad = new Prop("rock", Double.NaN, 4d, 1d, 1d, 1d, 0d, "#bbbbbb");
        assertThrows(
                ResponseStatusException.class,
                () -> ExhibitScene.validate(courtyard(List.of(bad))));
    }
}
