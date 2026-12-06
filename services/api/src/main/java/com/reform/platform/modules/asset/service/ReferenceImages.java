package com.reform.platform.modules.asset.service;

import com.reform.platform.common.Values;
import java.io.ByteArrayInputStream;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.Locale;
import javax.imageio.ImageIO;
import javax.imageio.stream.MemoryCacheImageInputStream;
import org.springframework.http.HttpStatus;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

/** Decodes only bounded PNG/JPEG data; extension, MIME headers and remote URLs are not trusted. */
public final class ReferenceImages {
    private ReferenceImages() {}

    public static final int MAX_BYTES = 8 * 1024 * 1024, MAX_EDGE = 8192, MAX_PIXELS = 20_000_000;

    public record ImageData(
            String name,
            String format,
            String mimeType,
            byte[] bytes,
            String sha256,
            int width,
            int height) {}

    public static ImageData read(MultipartFile file) {
        if (file.isEmpty()) throw Values.bad("参考图片不能为空");
        if (file.getSize() > MAX_BYTES)
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "参考图片不能超过8MiB");
        String raw =
                file.getOriginalFilename() == null
                        ? ""
                        : file.getOriginalFilename().replace('\\', '/');
        String name = raw.substring(raw.lastIndexOf('/') + 1);
        if (name.isBlank() || name.length() > 240 || name.chars().anyMatch(Character::isISOControl))
            throw Values.bad("参考图片文件名不合法");
        String suffix =
                name.contains(".")
                        ? name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT)
                        : "";
        if (!java.util.Set.of("png", "jpg", "jpeg").contains(suffix))
            throw Values.bad("参考图片仅支持PNG/JPEG，不支持SVG、HTML或外链");
        try {
            byte[] bytes = file.getBytes();
            boolean png =
                    bytes.length >= 20
                            && bytes[0] == (byte) 137
                            && bytes[1] == 80
                            && bytes[2] == 78
                            && bytes[3] == 71
                            && bytes[4] == 13
                            && bytes[5] == 10
                            && bytes[6] == 26
                            && bytes[7] == 10;
            boolean jpeg =
                    bytes.length >= 4
                            && bytes[0] == (byte) 255
                            && bytes[1] == (byte) 216
                            && bytes[2] == (byte) 255
                            && bytes[bytes.length - 2] == (byte) 255
                            && bytes[bytes.length - 1] == (byte) 217;
            if ((!png && !jpeg) || (png && !suffix.equals("png")) || (jpeg && suffix.equals("png")))
                throw Values.bad("图片扩展名与真实PNG/JPEG签名不一致");
            if (png) {
                byte[] ending = {0, 0, 0, 0, 73, 69, 78, 68, (byte) 174, 66, 96, (byte) 130};
                for (int i = 0; i < ending.length; i++)
                    if (bytes[bytes.length - ending.length + i] != ending[i])
                        throw Values.bad("PNG图片不完整或含额外尾部内容");
            }
            try (var input = new MemoryCacheImageInputStream(new ByteArrayInputStream(bytes))) {
                var readers = ImageIO.getImageReaders(input);
                if (!readers.hasNext()) throw Values.bad("无法识别参考图片");
                var reader = readers.next();
                try {
                    String decodedFormat = reader.getFormatName().toLowerCase(Locale.ROOT);
                    if (!(png && decodedFormat.equals("png"))
                            && !(jpeg
                                    && (decodedFormat.equals("jpeg")
                                            || decodedFormat.equals("jpg"))))
                        throw Values.bad("图片解码格式不匹配");
                    reader.setInput(input, true, true);
                    int width = reader.getWidth(0), height = reader.getHeight(0);
                    if (width < 1
                            || height < 1
                            || width > MAX_EDGE
                            || height > MAX_EDGE
                            || (long) width * height > MAX_PIXELS)
                        throw Values.bad("图片每边最多8192像素且总像素最多2000万");
                    var decoded = reader.read(0);
                    if (decoded == null
                            || decoded.getWidth() != width
                            || decoded.getHeight() != height) throw Values.bad("图片内容不完整");
                    return new ImageData(
                            name,
                            png ? "png" : "jpg",
                            png ? "image/png" : "image/jpeg",
                            bytes,
                            HexFormat.of()
                                    .formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)),
                            width,
                            height);
                } finally {
                    reader.dispose();
                }
            }
        } catch (ResponseStatusException error) {
            throw error;
        } catch (Exception error) {
            throw Values.bad("参考图片无法完整解码，请重新导出PNG/JPEG");
        }
    }
}
