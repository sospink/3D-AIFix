package com.reform.platform.modules.exhibit.domain;

import com.reform.platform.common.Values;
import java.io.*;
import java.nio.*;
import tools.jackson.databind.JsonNode;

/** Counts stored triangle primitives. Repeated scene instances do not alter file geometry. */
public final class ModelFaceCount {
    private ModelFaceCount() {}

    public static Long read(InputStream input, String format, long bytes) throws IOException {
        if ("obj".equalsIgnoreCase(format)) return objFaces(input);
        if ("stl".equalsIgnoreCase(format)) {
            byte[] header = input.readNBytes(84);
            if (header.length != 84) return null;
            long faces = Integer.toUnsignedLong(little(header).getInt(80));
            return 84 + faces * 50 == bytes ? faces : null;
        }
        if (!"glb".equalsIgnoreCase(format)) return null;
        byte[] prefix = input.readNBytes(20);
        if (prefix.length != 20) return null;
        ByteBuffer header = little(prefix);
        if (header.getInt() != 0x46546c67
                || header.getInt() != 2
                || Integer.toUnsignedLong(header.getInt()) != bytes) return null;
        int length = header.getInt();
        if (length < 2
                || length > 8 * 1024 * 1024
                || length > bytes - 20
                || header.getInt() != 0x4e4f534a) return null;
        JsonNode doc = Values.JSON.readTree(input.readNBytes(length));
        if (doc == null || !doc.path("meshes").isArray()) return null;
        long faces = 0;
        for (JsonNode mesh : doc.path("meshes")) {
            if (!mesh.path("primitives").isArray()) return null;
            for (JsonNode primitive : mesh.path("primitives")) {
                int mode = primitive.path("mode").asInt(4);
                if (mode >= 0 && mode < 4) continue;
                int index =
                        primitive.has("indices")
                                ? primitive.path("indices").asInt(-1)
                                : primitive.path("attributes").path("POSITION").asInt(-1);
                if (index < 0 || index >= doc.path("accessors").size()) return null;
                long count = doc.path("accessors").get(index).path("count").asLong(-1);
                if (count < 3 || mode < 4 || mode > 6 || (mode == 4 && count % 3 != 0)) return null;
                faces = Math.addExact(faces, mode == 4 ? count / 3 : count - 2);
            }
        }
        return faces;
    }

    private static Long objFaces(InputStream input) throws IOException {
        byte[] block = new byte[65536];
        int read;
        long faces = 0;
        // We count corners on each face line without storing the file or buffering an unbounded
        // line.
        boolean atStart = true, inToken = false, candidate = false, face = false, comment = false;
        int corners = 0;
        while ((read = input.read(block)) >= 0) {
            for (int i = 0; i < read; i++) {
                byte c = block[i];
                if (c == '\n' || c == '\r') {
                    if (face && corners < 3) return null;
                    if (face) faces += corners - 2;
                    atStart = true;
                    inToken = candidate = face = comment = false;
                    corners = 0;
                } else if (!comment) {
                    if (c == '#') {
                        comment = true;
                        continue;
                    }
                    boolean space = c == ' ' || c == '\t';
                    if (atStart && !space) {
                        atStart = false;
                        candidate = c == 'f';
                    } else if (candidate) {
                        face = space;
                        candidate = false;
                    } else if (face) {
                        if (c == '\\') return null;
                        if (!space && !inToken) corners++;
                        inToken = !space;
                    }
                }
            }
        }
        if (face && corners < 3) return null;
        return faces + (face ? corners - 2 : 0);
    }

    private static ByteBuffer little(byte[] data) {
        return ByteBuffer.wrap(data).order(ByteOrder.LITTLE_ENDIAN);
    }
}
