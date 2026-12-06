package com.reform.platform.modules.asset.domain;

/** A source is immutable; analysis and repair each produce a separate version. */
public enum VersionKind {
    SOURCE,
    CANONICAL,
    CANDIDATE
}
