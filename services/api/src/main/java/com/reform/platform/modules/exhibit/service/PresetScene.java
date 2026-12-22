package com.reform.platform.modules.exhibit.service;

import com.reform.platform.modules.exhibit.domain.ExhibitScene;
import com.reform.platform.modules.exhibit.domain.ExhibitScene.Prop;
import java.util.ArrayList;
import java.util.Locale;

/** Two hand-authored layouts using only the viewer's version-one scene kit. */
final class PresetScene {
    private PresetScene() {}

    static ExhibitScene select(String prompt) {
        String description = prompt.toLowerCase(Locale.ROOT);
        boolean dry =
                description.contains("柱")
                        || description.contains("晴")
                        || description.contains("廊")
                        || description.contains("column")
                        || description.contains("sunny");
        var objects = new ArrayList<Prop>();
        for (int side : new int[] {-1, 1}) {
            objects.add(
                    new Prop(
                            "wall",
                            side * 5.6,
                            0d,
                            .22,
                            2.15,
                            10.6,
                            0d,
                            dry ? "#d1c3a9" : "#94a29b"));
            if (dry) {
                for (int i = -2; i <= 2; i++) {
                    objects.add(
                            new Prop(
                                    "column", side * 2.7, i * 2.25, .43, 3.35, .43, 0d, "#e7dac1"));
                }
                objects.add(new Prop("bench", side * 2.3, -1.15, .54, .45, 1.55, 0d, "#afa38e"));
            } else {
                objects.add(
                        new Prop("lantern", side * 1.7, side * -.83, .38, .89, .38, 0d, "#7e887e"));
                for (int i = -2; i <= 2; i++) {
                    double x = side * (3.7 - i * .23);
                    objects.add(
                            new Prop("bamboo", x, i * 2d, .92, 2.84 + .17 * i, .76, 0d, "#516d56"));
                    objects.add(
                            new Prop(
                                    "rock",
                                    x - .48 * side,
                                    i * 2d + .52,
                                    .73,
                                    .48,
                                    .69,
                                    i * 15d,
                                    "#73807b"));
                }
                objects.add(
                        new Prop(
                                "puddle",
                                side * 1.3,
                                side * 1.17,
                                1.61,
                                .008,
                                .76,
                                18d,
                                "#97b1b5"));
            }
        }
        return ExhibitScene.validate(
                new ExhibitScene(
                        dry ? "晴日柱廊" : "雨后庭院",
                        dry ? "#cbdce2" : "#a6bbc0",
                        dry ? "#fff0d1" : "#d9edf6",
                        dry ? "#cfc1a7" : "#66736e",
                        dry ? .71 : .32,
                        objects,
                        prompt.replaceAll("\\p{Cc}", " "),
                        "preset-layout-v1",
                        null));
    }
}
