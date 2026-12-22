package com.reform.platform.common;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;

/** Copies at most the declared number of bytes while computing the digest. */
public record StreamDigest(long size, String sha256) {
    public static StreamDigest copy(InputStream in, OutputStream out, long maximum)
            throws IOException {
        MessageDigest digest;
        try {
            digest = MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
        byte[] block = new byte[65536];
        long total = 0;
        for (int n; (n = in.read(block)) != -1; ) {
            total += n;
            if (total > maximum) throw new ExcessLength();
            digest.update(block, 0, n);
            out.write(block, 0, n);
        }
        return new StreamDigest(total, HexFormat.of().formatHex(digest.digest()));
    }

    public static final class ExcessLength extends IOException {}
}
