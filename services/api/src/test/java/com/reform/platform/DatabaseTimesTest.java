package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;

import com.reform.platform.common.DatabaseTimes;
import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import org.junit.jupiter.api.Test;

class DatabaseTimesTest {
    @Test
    void serverEpochWinsOverAnIncorrectlyAssumedDriverTimestampZone() {
        var row = new LinkedHashMap<String, Object>();
        row.put("createdAt", Timestamp.from(Instant.parse("2026-12-05T10:15:01.873Z")));
        row.put("createdAtEpoch", new BigDecimal("1796436901.873"));
        DatabaseTimes.normalizeCreatedAt(row);
        assertEquals("2026-12-05T02:15:01.873Z", row.get("createdAt"));
        assertFalse(row.containsKey("createdAtEpoch"));
    }

    @Test
    void epochConversionKeepsFractionalPrecisionWithoutAnExtraTimezoneShift() {
        assertEquals(
                Instant.parse("2026-12-05T02:15:01.873456Z"),
                DatabaseTimes.fromEpoch(new BigDecimal("1796436901.873456")));
        assertEquals(Instant.EPOCH, DatabaseTimes.fromEpoch(0));
        assertEquals(
                Instant.parse("1969-12-31T23:59:59.500Z"),
                DatabaseTimes.fromEpoch(new BigDecimal("-0.5")));
    }

    @Test
    void JavaBusinessInstantsAreAlreadyUtcAndAreNotShiftedAgain() {
        var row =
                new LinkedHashMap<String, Object>(
                        Map.of(
                                "createdAt",
                                Timestamp.from(Instant.parse("2026-12-05T02:15:01.872Z"))));
        DatabaseTimes.normalizeCreatedAt(row);
        assertEquals("2026-12-05T02:15:01.872Z", row.get("createdAt"));
    }
}
