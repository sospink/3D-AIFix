package com.reform.platform.modules.exhibit.domain;

import com.reform.platform.common.Values;
import java.util.List;
import java.util.Set;

/** Version-one courtyard schema in metres. The animation path runs down the Z axis. */
public record ExhibitScene(
        String title,
        String sky,
        String light,
        String floor,
        Double roughness,
        List<Prop> objects,
        String prompt,
        String model,
        String responseId,
        String preset,
        Integer kitVersion,
        Camera camera) {
    public record Point(Double x, Double y, Double z) {}

    public record Camera(Point position, Point target, Double fov) {}

    public ExhibitScene {
        if (kitVersion == null) kitVersion = 1;
        if (preset == null) preset = "COURTYARD";
    }

    public ExhibitScene(
            String title,
            String sky,
            String light,
            String floor,
            Double roughness,
            List<Prop> objects,
            String prompt,
            String model,
            String responseId) {
        this(
                title,
                sky,
                light,
                floor,
                roughness,
                objects,
                prompt,
                model,
                responseId,
                "COURTYARD",
                1,
                null);
    }

    public static ExhibitScene freeze(ExhibitScene scene, Camera camera) {
        if (scene == null)
            scene =
                    new ExhibitScene(
                            "日光展厅",
                            "#d1c4ad",
                            "#ffe7c0",
                            "#a7a392",
                            0.76,
                            List.of(),
                            null,
                            null,
                            null,
                            "DAYLIGHT",
                            1,
                            null);
        Camera chosen = camera == null ? scene.camera : camera;
        if (chosen == null)
            chosen = new Camera(new Point(2.95, 1.67, -4.05), new Point(0d, .65, .05), 39d);
        return validate(
                new ExhibitScene(
                        scene.title,
                        scene.sky,
                        scene.light,
                        scene.floor,
                        scene.roughness,
                        scene.objects,
                        scene.prompt,
                        scene.model,
                        scene.responseId,
                        scene.preset,
                        scene.kitVersion,
                        chosen));
    }

    public record Prop(
            String type,
            Double x,
            Double z,
            Double width,
            Double height,
            Double depth,
            Double yaw,
            String color) {}

    private static final Set<String> TYPES =
            Set.of("bamboo", "rock", "lantern", "wall", "bench", "puddle", "column");

    public static ExhibitScene validate(ExhibitScene scene) {
        if (scene == null) return null;
        if (!text(scene.title, 96)
                || scene.title.isBlank()
                || !optional(scene.prompt, 2000)
                || !optional(scene.model, 120)
                || !optional(scene.responseId, 240)
                || !color(scene.sky)
                || !color(scene.light)
                || !color(scene.floor)
                || !between(scene.roughness, 0, 1)
                || scene.objects == null
                || scene.kitVersion != 1
                || !Set.of("COURTYARD", "DAYLIGHT").contains(scene.preset)
                || scene.objects.isEmpty() != "DAYLIGHT".equals(scene.preset)
                || scene.objects.size() > 48) throw Values.bad("场景参数超出支持范围");
        if (scene.camera != null) validateCamera(scene.camera);
        for (Prop p : scene.objects) {
            if (p == null
                    || p.type == null
                    || !TYPES.contains(p.type)
                    || !color(p.color)
                    || !between(p.x, -7, 7)
                    || !between(p.z, -7, 7)
                    || !between(p.yaw, -360, 360)
                    || !between(p.width, .01, 12)
                    || !between(p.depth, .01, 12)
                    || !between(p.height, .001, 8)) throw Values.bad("场景构件无效");
            if (p.type.equals("puddle") && p.height > .05) throw Values.bad("积水高度过大");
            double angle = Math.toRadians(p.yaw),
                    cosine = Math.abs(Math.cos(angle)),
                    sine = Math.abs(Math.sin(angle));
            double halfX = (p.width * cosine + p.depth * sine) / 2,
                    halfZ = (p.width * sine + p.depth * cosine) / 2;
            if (Math.abs(p.x) < halfX + .60
                    && Math.abs(p.z) < halfZ + 1.65
                    && !p.type.equals("puddle")) throw Values.bad("场景构件阻挡模型行走通道");
        }
        return scene;
    }

    private static void validateCamera(Camera camera) {
        Point eye = camera.position, target = camera.target;
        if (!validPoint(eye, 24) || !validPoint(target, 8) || !between(camera.fov, 20, 75))
            throw Values.bad("展示镜头超出范围");
        double distance =
                Math.hypot(Math.hypot(eye.x - target.x, eye.z - target.z), eye.y - target.y);
        if (distance < 1.499 || distance > 11.001 || eye.y < target.y) throw Values.bad("展示镜头位置无效");
    }

    private static boolean validPoint(Point point, double limit) {
        return point != null
                && between(point.x, -limit, limit)
                && between(point.y, -limit, limit)
                && between(point.z, -limit, limit);
    }

    private static boolean optional(String value, int max) {
        return value == null || text(value, max);
    }

    private static boolean text(String value, int max) {
        return value != null
                && value.length() <= max
                && value.chars().noneMatch(Character::isISOControl);
    }

    private static boolean color(String value) {
        return value != null && value.matches("#[a-fA-F0-9]{6}");
    }

    private static boolean between(Double value, double min, double max) {
        return value != null && Double.isFinite(value) && value >= min && value <= max;
    }
}
