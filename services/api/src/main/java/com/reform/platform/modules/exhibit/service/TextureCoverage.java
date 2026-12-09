package com.reform.platform.modules.exhibit.service;

import java.util.Arrays;

/** Matches the multiset of oriented surface triangles, independent of UV seams and draw order. */
final class TextureCoverage {
    private final float[] coordinates;
    private final int[] heads, next;
    private final double[] minimum = {
        Double.POSITIVE_INFINITY, Double.POSITIVE_INFINITY, Double.POSITIVE_INFINITY
    };
    private double tolerance;
    private int count;
    private long comparisonsLeft;

    static void verify(byte[] sourceBytes, byte[] resultBytes) {
        var source = TextureGlb.read(sourceBytes);
        var result = TextureGlb.read(resultBytes);
        if (source.faces() != result.faces()) throw TextureGlb.mismatch();
        var coverage = new TextureCoverage(source);
        result.triangles(coverage::consume);
    }

    private TextureCoverage(TextureGlb source) {
        coordinates = new float[9 * source.faces()];
        // Bound work even when many distinct faces have exactly the same centroid.
        comparisonsLeft = Math.max(4096, 64L * source.faces());
        next = new int[source.faces()];
        heads = new int[Integer.highestOneBit(source.faces()) * 2];
        Arrays.fill(heads, -1);
        double[] maximum = {
            Double.NEGATIVE_INFINITY, Double.NEGATIVE_INFINITY, Double.NEGATIVE_INFINITY
        };
        source.triangles(
                triangle -> {
                    System.arraycopy(triangle, 0, coordinates, 9 * count++, 9);
                    for (int i = 0; i < 9; i++) {
                        int axis = i % 3;
                        minimum[axis] = Math.min(minimum[axis], triangle[i]);
                        maximum[axis] = Math.max(maximum[axis], triangle[i]);
                    }
                });
        double span = 0, precision = 0;
        for (int axis = 0; axis < 3; axis++) {
            span = Math.max(span, maximum[axis] - minimum[axis]);
            precision =
                    Math.max(
                            precision,
                            Math.ulp(
                                    (float)
                                            Math.max(
                                                    Math.abs(maximum[axis]),
                                                    Math.abs(minimum[axis]))));
        }
        tolerance = Math.max(span * 1e-6, 2 * precision);
        double cell = 4 * tolerance;
        for (int face = 0; face < count; face++) {
            int at = face * 9;
            int slot =
                    bucket(
                            cell(coordinates, at, 0, cell),
                            cell(coordinates, at, 1, cell),
                            cell(coordinates, at, 2, cell));
            next[face] = heads[slot];
            heads[slot] = face;
        }
    }

    private long cell(float[] vertices, int offset, int axis, double cellSize) {
        int i = offset + axis;
        double centre = ((double) vertices[i] + vertices[i + 3] + vertices[i + 6]) / 3;
        return (long) Math.floor((centre - minimum[axis]) / cellSize);
    }

    private int bucket(long x, long y, long z) {
        long hash = (x * 73856093L) ^ (y * 19349663L) ^ (z * 83492791L);
        return ((int) (hash ^ (hash >>> 32))) & (heads.length - 1);
    }

    private void consume(float[] triangle) {
        long x = cell(triangle, 0, 0, 4 * tolerance),
                y = cell(triangle, 0, 1, 4 * tolerance),
                z = cell(triangle, 0, 2, 4 * tolerance);
        // Try the centroid's own cell first. Neighbours cover small round-off at grid boundaries.
        if (take(bucket(x, y, z), triangle)) return;
        for (int dx = -1; dx <= 1; dx++)
            for (int dy = -1; dy <= 1; dy++)
                for (int dz = -1; dz <= 1; dz++)
                    if ((dx != 0 || dy != 0 || dz != 0)
                            && take(bucket(x + dx, y + dy, z + dz), triangle)) return;
        throw TextureGlb.mismatch();
    }

    private boolean take(int slot, float[] result) {
        int previous = -1;
        for (int face = heads[slot]; face >= 0; face = next[face]) {
            if (--comparisonsLeft < 0) throw TextureGlb.unsupported();
            if (matches(face, result)) {
                if (previous < 0) heads[slot] = next[face];
                else next[previous] = next[face];
                return true;
            }
            previous = face;
        }
        return false;
    }

    private boolean matches(int face, float[] result) {
        for (int shift = 0; shift < 9; shift += 3) {
            boolean equal = true;
            for (int i = 0; i < 9; i++)
                if (Math.abs((double) coordinates[face * 9 + (i + shift) % 9] - result[i])
                        > tolerance) {
                    equal = false;
                    break;
                }
            if (equal) return true;
        }
        return false;
    }
}
