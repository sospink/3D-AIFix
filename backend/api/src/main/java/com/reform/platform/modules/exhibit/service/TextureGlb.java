package com.reform.platform.modules.exhibit.service;

import com.reform.platform.common.Values;
import java.nio.*;
import java.util.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.*;

/** Static uncompressed GLB triangle streams accepted for texture generation. */
final class TextureGlb {
    static final int MAX_TRIANGLES = 1_500_000;
    private final ObjectNode doc;
    private final ByteBuffer bin;
    private final List<Draw> draws = new ArrayList<>();
    private int faces;
    private static final double[] IDENTITY = {1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1};

    static ExhibitCloudException unsupported() {
        return new ExhibitCloudException("TEXTURE_GEOMETRY_UNSUPPORTED", false);
    }

    static ExhibitCloudException mismatch() {
        return new ExhibitCloudException("TEXTURE_GEOMETRY_MISMATCH", false);
    }

    private static void require(boolean valid) {
        if (!valid) throw unsupported();
    }

    static TextureGlb read(byte[] data) {
        try {
            return new TextureGlb(data);
        } catch (ExhibitCloudException e) {
            throw e;
        } catch (RuntimeException e) {
            throw unsupported();
        }
    }

    private TextureGlb(byte[] data) {
        var glb = ByteBuffer.wrap(data).order(ByteOrder.LITTLE_ENDIAN);
        require(glb.getInt() == 0x46546c67 && glb.getInt() == 2 && glb.getInt() == data.length);
        int jsonSize = glb.getInt();
        require(
                jsonSize > 0
                        && jsonSize <= 8 * 1024 * 1024
                        && (jsonSize & 3) == 0
                        && glb.getInt() == 0x4e4f534a);
        byte[] json = new byte[jsonSize];
        glb.get(json);
        doc = (ObjectNode) Values.JSON.readTree(json);
        int binarySize = glb.getInt();
        require(glb.getInt() == 0x004e4942 && binarySize == glb.remaining());
        bin = glb.slice().order(ByteOrder.LITTLE_ENDIAN);
        require(
                doc.path("buffers").size() == 1
                        && !doc.path("buffers").get(0).has("uri")
                        && doc.path("meshes").size() > 0
                        && doc.path("nodes").size() > 0
                        && doc.path("nodes").size() <= 65536
                        && doc.path("scenes").size() > 0
                        && doc.path("animations").isEmpty()
                        && doc.path("skins").isEmpty()
                        && doc.path("extensionsRequired").isEmpty());
        var scene = doc.path("scenes").get(doc.path("scene").asInt(0));
        require(scene != null && scene.path("nodes").isArray() && !scene.path("nodes").isEmpty());
        boolean[] seen = new boolean[doc.path("nodes").size()];
        for (var root : scene.path("nodes")) walk(root.asInt(-1), IDENTITY, seen, 0);
        require(faces > 0);
    }

    private void walk(int id, double[] parent, boolean[] seen, int depth) {
        require(depth <= 128 && id >= 0 && id < seen.length && !seen[id]);
        seen[id] = true;
        var node = doc.path("nodes").get(id);
        require(!node.has("skin") && !node.has("weights") && !node.has("extensions"));
        double[] local = transform(node), world = new double[16];
        require(local[3] == 0 && local[7] == 0 && local[11] == 0 && local[15] == 1);
        for (int column = 0; column < 4; column++)
            for (int row = 0; row < 4; row++) {
                for (int k = 0; k < 4; k++)
                    world[column * 4 + row] += parent[k * 4 + row] * local[column * 4 + k];
                require(Double.isFinite(world[column * 4 + row]));
            }
        if (node.has("mesh")) {
            var mesh = doc.path("meshes").get(node.path("mesh").asInt(-1));
            require(
                    mesh != null
                            && !mesh.has("weights")
                            && mesh.path("primitives").isArray()
                            && !mesh.path("primitives").isEmpty());
            double det =
                    world[0] * (world[5] * world[10] - world[6] * world[9])
                            - world[4] * (world[1] * world[10] - world[2] * world[9])
                            + world[8] * (world[1] * world[6] - world[2] * world[5]);
            require(Double.isFinite(det) && det != 0);
            for (var primitive : mesh.path("primitives")) addDraw(primitive, world, det < 0);
        }
        require(!node.has("children") || node.path("children").isArray());
        for (var child : node.path("children")) walk(child.asInt(-1), world, seen, depth + 1);
    }

    private void addDraw(JsonNode primitive, double[] world, boolean mirrored) {
        require(
                primitive.path("mode").asInt(4) == 4
                        && !primitive.has("targets")
                        && !primitive.has("extensions"));
        var positions = accessor(primitive.path("attributes").path("POSITION").asInt(-1), true);
        var indices =
                primitive.has("indices")
                        ? accessor(primitive.get("indices").asInt(-1), false)
                        : null;
        var attributes = primitive.path("attributes");
        var normal =
                attributes.has("NORMAL")
                        ? accessor(attributes.get("NORMAL").asInt(-1), true)
                        : null;
        require(normal == null || normal.count == positions.count);
        var draw = new Draw(positions, indices, normal, world, mirrored);
        require(
                draw.size() > 0
                        && draw.size() % 3 == 0
                        && draw.size() / 3 <= MAX_TRIANGLES - faces
                        && draws.size() < 65536);
        faces += draw.size() / 3;
        draws.add(draw);
    }

    int faces() {
        return faces;
    }

    ObjectNode copyDocument() {
        return doc.deepCopy();
    }

    ByteBuffer geometryBuffer() {
        return bin.asReadOnlyBuffer();
    }

    private static double[] transform(JsonNode node) {
        if (node.has("matrix")) {
            require(!node.has("scale") && !node.has("translation") && !node.has("rotation"));
            return numbers(node.get("matrix"), new double[16]);
        }
        double[] t = numbers(node.get("translation"), new double[] {0, 0, 0}),
                s = numbers(node.get("scale"), new double[] {1, 1, 1}),
                q = numbers(node.get("rotation"), new double[] {0, 0, 0, 1});
        double x = q[0], y = q[1], z = q[2], w = q[3];
        require(Math.abs(x * x + y * y + z * z + w * w - 1) < 0.001);
        return new double[] {
            (1 - 2 * y * y - 2 * z * z) * s[0],
            (2 * x * y + 2 * z * w) * s[0],
            (2 * x * z - 2 * y * w) * s[0],
            0,
            (2 * x * y - 2 * z * w) * s[1],
            (1 - 2 * x * x - 2 * z * z) * s[1],
            (2 * y * z + 2 * x * w) * s[1],
            0,
            (2 * x * z + 2 * y * w) * s[2],
            (2 * y * z - 2 * x * w) * s[2],
            (1 - 2 * x * x - 2 * y * y) * s[2],
            0,
            t[0],
            t[1],
            t[2],
            1
        };
    }

    private static double[] numbers(JsonNode array, double[] fallback) {
        if (array != null) {
            require(array.size() == fallback.length);
            for (int i = 0; i < fallback.length; i++) {
                fallback[i] = array.get(i).asDouble(Double.NaN);
                require(Double.isFinite(fallback[i]));
            }
        }
        return fallback;
    }

    private record Accessor(int start, int stride, int count, int type) {}

    private record Draw(
            Accessor positions,
            Accessor indices,
            Accessor normal,
            double[] transform,
            boolean mirrored) {
        int size() {
            return indices == null ? positions.count : indices.count;
        }
    }

    private Accessor accessor(int id, boolean position) {
        JsonNode a = doc.path("accessors").get(id);
        require(a != null && !a.has("sparse") && !a.path("normalized").asBoolean(false));
        JsonNode v = doc.path("bufferViews").get(a.path("bufferView").asInt(-1));
        require(v != null && v.path("buffer").asInt(-1) == 0 && !v.has("extensions"));
        int type = a.path("componentType").asInt(-1);
        int width =
                position
                        ? 12
                        : switch (type) {
                            case 5121 -> 1;
                            case 5123 -> 2;
                            case 5125 -> 4;
                            default -> throw unsupported();
                        };
        require(
                position
                        ? (type == 5126 && a.path("type").asString("").equals("VEC3"))
                        : a.path("type").asString("").equals("SCALAR"));
        int start = v.path("byteOffset").asInt(0),
                offset = a.path("byteOffset").asInt(0),
                len = v.path("byteLength").asInt(-1),
                count = a.path("count").asInt(-1),
                stride = v.path("byteStride").asInt(width);
        require(
                start >= 0
                        && len >= 0
                        && (long) start + len <= bin.limit()
                        && offset >= 0
                        && count > 0
                        && stride >= width
                        && stride <= 252
                        && offset + (count - 1L) * stride + width <= len);
        return new Accessor(start + offset, stride, count, type);
    }

    private int index(Draw d, int at) {
        if (d.mirrored && at % 3 != 0) at = at % 3 == 1 ? at + 1 : at - 1;
        int i = at;
        if (d.indices != null) {
            var a = d.indices;
            int off = a.start + at * a.stride;
            i =
                    switch (a.type) {
                        case 5121 -> Byte.toUnsignedInt(bin.get(off));
                        case 5123 -> Short.toUnsignedInt(bin.getShort(off));
                        default -> bin.getInt(off);
                    };
        }
        require(i >= 0 && i < d.positions.count);
        return i;
    }

    interface TriangleConsumer {
        void accept(float[] points);
    }

    private void position(Draw draw, int vertex, float[] out, int at) {
        int p = draw.positions.start + vertex * draw.positions.stride;
        double x = bin.getFloat(p), y = bin.getFloat(p + 4), z = bin.getFloat(p + 8);
        double[] m = draw.transform;
        for (int axis = 0; axis < 3; axis++) {
            out[at + axis] =
                    (float) (m[axis] * x + m[4 + axis] * y + m[8 + axis] * z + m[12 + axis]);
            require(Float.isFinite(out[at + axis]));
        }
    }

    private void normal(Draw draw, int vertex, float[] out) {
        int p = draw.normal.start + vertex * draw.normal.stride;
        double x = bin.getFloat(p), y = bin.getFloat(p + 4), z = bin.getFloat(p + 8);
        var m = draw.transform;
        // Inverse transpose, omitting the common positive scale removed by normalization.
        double nx =
                (m[5] * m[10] - m[6] * m[9]) * x
                        + (m[9] * m[2] - m[1] * m[10]) * y
                        + (m[1] * m[6] - m[2] * m[5]) * z;
        double ny =
                (m[6] * m[8] - m[4] * m[10]) * x
                        + (m[0] * m[10] - m[2] * m[8]) * y
                        + (m[2] * m[4] - m[0] * m[6]) * z;
        double nz =
                (m[4] * m[9] - m[5] * m[8]) * x
                        + (m[1] * m[8] - m[0] * m[9]) * y
                        + (m[0] * m[5] - m[1] * m[4]) * z;
        double len = Math.hypot(Math.hypot(nx, ny), nz);
        require(Double.isFinite(len) && len > 0);
        double factor = (draw.mirrored ? -1 : 1) / len;
        out[0] = (float) (nx * factor);
        out[1] = (float) (ny * factor);
        out[2] = (float) (nz * factor);
    }

    private void usedVertices(Draw d, BitSet used) {
        used.clear();
        for (int i = 0; i < d.size(); i++) used.set(index(d, i));
    }

    private byte[] flatten() {
        boolean hasNormals = draws.stream().anyMatch(d -> d.normal != null);
        int vertices = 0;
        BitSet used = new BitSet();
        for (var draw : draws) {
            if (hasNormals && draw.normal == null) vertices += draw.size();
            else {
                usedVertices(draw, used);
                vertices += used.cardinality();
            }
        }
        var packed = new TextureMeshBuffer(vertices, faces, hasNormals);
        float[] xyz = new float[9], n = new float[3];
        int base = 0;
        for (var draw : draws) {
            if (hasNormals && draw.normal == null) {
                // A missing NORMAL accessor specifies flat shading. Keep its vertices per-face.
                for (int i = 0; i < draw.size(); i += 3) {
                    for (int corner = 0; corner < 3; corner++)
                        position(draw, index(draw, i + corner), xyz, 3 * corner);
                    TextureMeshBuffer.faceNormal(xyz, n);
                    for (int corner = 0; corner < 3; corner++) {
                        packed.vertex(xyz, corner * 3, n);
                        packed.index(base++);
                    }
                }
            } else {
                usedVertices(draw, used);
                int[] originalIds = used.stream().toArray();
                for (int vertex : originalIds) {
                    position(draw, vertex, xyz, 0);
                    if (hasNormals) normal(draw, vertex, n);
                    packed.vertex(xyz, 0, n);
                }
                for (int i = 0; i < draw.size(); i++)
                    packed.index(base + Arrays.binarySearch(originalIds, index(draw, i)));
                base += originalIds.length;
            }
        }
        return packed.glb();
    }

    void triangles(TriangleConsumer visit) {
        float[] xyz = new float[9];
        for (var d : draws) {
            for (int i = 0; i < d.size(); i++) {
                position(d, index(d, i), xyz, i % 3 * 3);
                if (i % 3 == 2) visit.accept(xyz);
            }
        }
    }

    static byte[] prepare(byte[] original) {
        TextureGlb model = read(original);
        model.triangles(points -> {});
        var simple =
                model.doc.path("nodes").size() == 1
                        && model.doc.path("meshes").size() == 1
                        && model.doc.path("scenes").size() == 1
                        && Arrays.equals(model.draws.getFirst().transform, IDENTITY);
        if (simple && model.draws.size() == 1) return original;
        if (simple) {
            var primitives = model.doc.path("meshes").get(0).path("primitives");
            var first = primitives.get(0).path("attributes");
            boolean same = true;
            for (var p : primitives) same &= first.equals(p.path("attributes"));
            if (same) return model.join();
        }
        return model.flatten();
    }

    private byte[] join() {
        var primitives = (ArrayNode) doc.path("meshes").get(0).path("primitives");
        ObjectNode first = (ObjectNode) primitives.get(0);
        for (var p : primitives) require(first.path("attributes").equals(p.path("attributes")));
        int originalLen = bin.capacity(), newLen = Math.addExact(originalLen, faces * 12);
        require(newLen < 50_000_000);
        ArrayNode views = (ArrayNode) doc.path("bufferViews"),
                accessors = (ArrayNode) doc.path("accessors");
        int viewId = views.size(), accessorId = accessors.size();
        views.addObject()
                .put("buffer", 0)
                .put("byteOffset", originalLen)
                .put("byteLength", faces * 12)
                .put("target", 34963);
        accessors
                .addObject()
                .put("bufferView", viewId)
                .put("componentType", 5125)
                .put("count", faces * 3)
                .put("type", "SCALAR");
        first.put("indices", accessorId);
        primitives.removeAll();
        primitives.add(first);
        ((ObjectNode) doc.path("buffers").get(0)).put("byteLength", newLen);
        byte[] json = Values.JSON.writeValueAsBytes(doc);
        int padded = (json.length + 3) & ~3;
        int size = 28 + padded + newLen;
        require(size < 50_000_000);
        ByteBuffer out = ByteBuffer.allocate(size).order(ByteOrder.LITTLE_ENDIAN);
        out.putInt(0x46546c67).putInt(2).putInt(size).putInt(padded).putInt(0x4e4f534a).put(json);
        while (out.position() < 20 + padded) out.put((byte) ' ');
        out.putInt(newLen).putInt(0x004e4942).put(bin.duplicate());
        for (var draw : draws) for (int i = 0; i < draw.size(); i++) out.putInt(index(draw, i));
        return out.array();
    }
}
