package com.reform.platform.common;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

public final class Values {
    private Values() {}

    public static final JsonMapper JSON = JsonMapper.builder().build();

    public static ResponseStatusException bad(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }

    public static ResponseStatusException conflict(String message) {
        return new ResponseStatusException(HttpStatus.CONFLICT, message);
    }

    public static ResponseStatusException missing() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "记录不存在或无访问权限");
    }

    public static ResponseStatusException forbidden() {
        return new ResponseStatusException(HttpStatus.FORBIDDEN, "当前角色不允许此操作");
    }

    public static Map<String, Object> camel(Map<String, Object> row) {
        Map<String, Object> result = new LinkedHashMap<>();
        row.forEach(
                (key, value) -> {
                    StringBuilder name = new StringBuilder();
                    boolean uppercase = false;
                    for (char c : key.toCharArray()) {
                        if (c == '_') {
                            uppercase = true;
                        } else {
                            name.append(
                                    uppercase
                                            ? Character.toUpperCase(c)
                                            : Character.toLowerCase(c));
                            uppercase = false;
                        }
                    }
                    result.put(name.toString(), value);
                });
        return result;
    }

    public static List<Map<String, Object>> camelList(List<Map<String, Object>> rows) {
        return rows.stream().map(Values::camel).toList();
    }

    public static Map<String, Object> object(Object encoded) {
        if (encoded == null) return new LinkedHashMap<>();
        if (encoded instanceof Map<?, ?> map) {
            Map<String, Object> result = new LinkedHashMap<>();
            map.forEach((k, v) -> result.put(k.toString(), v));
            return result;
        }
        try {
            return JSON.readValue(encoded.toString(), Map.class);
        } catch (Exception error) {
            throw bad("对象字段格式不正确");
        }
    }

    public static String encode(Object value) {
        return JSON.writeValueAsString(value);
    }

    public static int page(int page) {
        if (page < 1 || page > 1000000) throw bad("页码需在1至1000000之间");
        return page;
    }

    public static int size(int size) {
        if (size < 1 || size > 100) throw bad("每页数量需在1至100之间");
        return size;
    }

    public static Map<String, Object> page(
            List<Map<String, Object>> rows, long total, int page, int size) {
        return Map.of("items", rows, "total", total, "page", page, "size", size);
    }

    public static String like(String text) {
        if (text != null && text.length() > 200) throw bad("搜索词最多200字");
        return "%"
                + (text == null
                        ? ""
                        : text.replace("!", "!!").replace("%", "!%").replace("_", "!_"))
                + "%";
    }
}
