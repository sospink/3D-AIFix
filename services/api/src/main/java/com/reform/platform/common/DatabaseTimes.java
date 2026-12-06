package com.reform.platform.common;

import java.math.BigDecimal;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.Map;
import javax.sql.DataSource;
import org.springframework.stereotype.Component;

/**
 * Database-generated TIMESTAMP values need their actual server epoch, not an assumed JDBC zone.
 * Business timestamps already originate as Java Instants; do not shift historical business rows.
 */
@Component
public class DatabaseTimes {
    private final boolean mysql;

    public DatabaseTimes(DataSource source) {
        try (var connection = source.getConnection()) {
            mysql =
                    connection
                            .getMetaData()
                            .getDatabaseProductName()
                            .toLowerCase(java.util.Locale.ROOT)
                            .contains("mysql");
        } catch (SQLException error) {
            throw new IllegalStateException("Cannot determine database timestamp dialect", error);
        }
    }

    public boolean isMysql() {
        return mysql;
    }

    /** The expression is a constant SQL column supplied by a repository, never request input. */
    public String epochColumn(String expression) {
        return mysql
                ? "UNIX_TIMESTAMP(" + expression + ") AS created_at_epoch"
                : "NULL AS created_at_epoch";
    }

    public static void normalizeCreatedAt(Map<String, Object> record) {
        Object epoch = record.remove("createdAtEpoch");
        if (epoch != null) {
            record.put("createdAt", fromEpoch(epoch).toString());
            return;
        }
        Object value = record.get("createdAt");
        if (value instanceof Timestamp timestamp)
            record.put("createdAt", timestamp.toInstant().toString());
        else if (value instanceof Instant instant) record.put("createdAt", instant.toString());
    }

    public static Instant fromEpoch(Object epoch) {
        BigDecimal seconds = new BigDecimal(epoch.toString());
        long whole = seconds.toBigInteger().longValueExact();
        long nanos = seconds.subtract(BigDecimal.valueOf(whole)).movePointRight(9).longValueExact();
        return Instant.ofEpochSecond(whole, nanos);
    }
}
