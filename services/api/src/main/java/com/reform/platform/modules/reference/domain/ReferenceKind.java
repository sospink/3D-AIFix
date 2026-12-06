package com.reform.platform.modules.reference.domain;

public enum ReferenceKind {
    NOTE,
    DIMENSION,
    IMAGE;

    public boolean matches(Object value) {
        return name().equals(value);
    }

    public static boolean isTextKind(String value) {
        return NOTE.matches(value) || DIMENSION.matches(value);
    }
}
