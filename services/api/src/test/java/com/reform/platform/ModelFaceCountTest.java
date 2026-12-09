package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;

import com.reform.platform.modules.exhibit.domain.ModelFaceCount;
import java.io.*;
import java.nio.*;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;

class ModelFaceCountTest {
    @Test
    void readOnlyGlbHeaderAndCountIndexedAndUnindexedPrimitives() throws IOException {
        String source =
                "{\"accessors\":[{\"count\":12},{\"count\":5}],\"meshes\":[{\"primitives\":[{\"indices\":0},{\"mode\":5,\"attributes\":{\"POSITION\":1}}]}]}";
        byte[] json = source.getBytes(StandardCharsets.UTF_8);
        var header =
                ByteBuffer.allocate(20 + json.length)
                        .order(ByteOrder.LITTLE_ENDIAN)
                        .putInt(0x46546c67)
                        .putInt(2)
                        .putInt(120000000)
                        .putInt(json.length)
                        .putInt(0x4e4f534a)
                        .put(json);
        assertEquals(
                7L,
                ModelFaceCount.read(new ByteArrayInputStream(header.array()), "glb", 120000000));
    }

    @Test
    void scanObjTrianglesAndQuadsWithCommentsAndMixedLineEndings() throws IOException {
        byte[] obj =
                "# f 1 2 3\nv 0 0 0\r\n f\t1 2 3 4 # quad\nf 1/3 4/5 7/3"
                        .getBytes(StandardCharsets.UTF_8);
        assertEquals(3L, ModelFaceCount.read(new ByteArrayInputStream(obj), "obj", obj.length));
    }
}
