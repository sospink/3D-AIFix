package com.reform.platform.modules.vision.dto;

import com.reform.platform.common.Values;
import java.util.Map;
import java.util.Set;

/** Explicit parsing prevents Jackson coercion of consent, revision and model identifiers. */
public final class VisionRequests {
    public static final int MAX_MANUAL_NOTE_CHARS = 1600;

    private VisionRequests() {}

    public record Create(
            int revision, String idempotencyKey, String expectedProvider, String expectedModel) {
        public static Create parse(Map<String, Object> input) {
            if (!input.keySet()
                            .equals(
                                    Set.of(
                                            "revision",
                                            "consent",
                                            "idempotencyKey",
                                            "expectedProvider",
                                            "expectedModel"))
                    || !Boolean.TRUE.equals(input.get("consent")))
                throw Values.bad("必须明确同意发送参考图，并提供revision、幂等键及已核对的目标模型");
            int expected = VisionRequests.revision(input.get("revision"));
            String key = text(input.get("idempotencyKey"), 128, "幂等键");
            String provider = text(input.get("expectedProvider"), 32, "已核对的服务商");
            String model = text(input.get("expectedModel"), 120, "已核对的模型");
            if (!key.matches("[A-Za-z0-9_-]{16,128}")) throw Values.bad("幂等键需为16至128位安全字母、数字或连字符");
            return new Create(expected, key, provider, model);
        }
    }

    public record Apply(int revision, String description) {
        public static Apply parse(Map<String, Object> input) {
            if (!input.keySet().equals(Set.of("revision", "description")))
                throw Values.bad("人工引用只接受revision与description");
            return new Apply(
                    VisionRequests.revision(input.get("revision")),
                    text(input.get("description"), MAX_MANUAL_NOTE_CHARS, "人工引用文字"));
        }
    }

    public static String text(Object value, int maximum, String label) {
        if (!(value instanceof String text)
                || text.isBlank()
                || text.length() > maximum
                || text.chars()
                        .anyMatch(
                                character ->
                                        Character.isISOControl(character)
                                                && character != '\n'
                                                && character != '\r'
                                                && character != '\t'))
            throw Values.bad(label + "为空、超限或包含非法控制字符");
        return text.trim();
    }

    private static int revision(Object value) {
        if (!(value instanceof Integer
                || value instanceof Long
                || value instanceof java.math.BigInteger)) throw Values.bad("revision必须为非负JSON整数");
        try {
            int revision = new java.math.BigInteger(value.toString()).intValueExact();
            if (revision < 0 || revision == Integer.MAX_VALUE) throw new ArithmeticException();
            return revision;
        } catch (ArithmeticException error) {
            throw Values.bad("revision超出支持范围");
        }
    }
}
