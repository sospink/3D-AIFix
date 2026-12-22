package com.reform.platform.modules.reference.dto;

import com.reform.platform.common.Values;
import jakarta.validation.constraints.NotNull;
import java.util.List;
import java.util.Map;

/** JSON-number validation deliberately rejects strings and fractional revisions. */
public final class VersionContextRequests {
    private VersionContextRequests() {}

    public record Selection(
            @NotNull Object revision,
            List<Map<String, Object>> selections,
            String protectionNote) {}

    public record Reference(
            @NotNull Object revision,
            String kind,
            String title,
            String description,
            List<Map<String, Object>> dimensions) {}

    public record Edit(
            @NotNull Object revision,
            String title,
            String description,
            List<Map<String, Object>> dimensions) {}

    public static int revision(Object value) {
        if (!(value instanceof Integer
                || value instanceof Long
                || value instanceof java.math.BigInteger)) throw Values.bad("revision必须为非负JSON整数");
        try {
            int result = new java.math.BigInteger(value.toString()).intValueExact();
            if (result < 0 || result == Integer.MAX_VALUE) throw new ArithmeticException();
            return result;
        } catch (ArithmeticException error) {
            throw Values.bad("revision超出允许范围");
        }
    }

    public static int revisionParameter(String value) {
        if (value == null || !value.matches("0|[1-9][0-9]{0,9}"))
            throw Values.bad("revision必须为非负整数");
        return revision(new java.math.BigInteger(value));
    }
}
