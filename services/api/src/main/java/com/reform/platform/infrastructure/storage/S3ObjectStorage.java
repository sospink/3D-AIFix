package com.reform.platform.infrastructure.storage;

import jakarta.annotation.PreDestroy;
import java.io.ByteArrayInputStream;
import java.net.URI;
import java.time.Duration;
import java.util.Arrays;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Service;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.S3Configuration;
import software.amazon.awssdk.services.s3.model.S3Exception;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;

@Service
public class S3ObjectStorage implements ObjectStorageService, ApplicationRunner {
    private final S3Client client;
    private final S3Presigner presigner;
    private final String bucket;
    private final boolean createBucket;

    public S3ObjectStorage(
            @Value("${app.storage.enabled}") boolean enabled,
            @Value("${app.storage.endpoint}") String endpoint,
            @Value("${app.storage.region}") String region,
            @Value("${app.storage.bucket}") String bucket,
            @Value("${app.storage.access-key}") String accessKey,
            @Value("${app.storage.secret-key}") String secretKey,
            @Value("${app.storage.create-bucket}") boolean createBucket) {
        this.bucket = bucket;
        this.createBucket = createBucket;
        if (!enabled) {
            client = null;
            presigner = null;
            return;
        }
        if (accessKey.isBlank() || secretKey.isBlank())
            throw new IllegalStateException("S3 credentials required when enabled");
        var credentials =
                StaticCredentialsProvider.create(AwsBasicCredentials.create(accessKey, secretKey));
        client =
                S3Client.builder()
                        .endpointOverride(URI.create(endpoint))
                        .region(Region.of(region))
                        .credentialsProvider(credentials)
                        .forcePathStyle(true)
                        .httpClientBuilder(
                                UrlConnectionHttpClient.builder()
                                        .connectionTimeout(Duration.ofSeconds(2))
                                        .socketTimeout(Duration.ofSeconds(5)))
                        .build();
        presigner =
                S3Presigner.builder()
                        .endpointOverride(URI.create(endpoint))
                        .region(Region.of(region))
                        .credentialsProvider(credentials)
                        .serviceConfiguration(
                                S3Configuration.builder().pathStyleAccessEnabled(true).build())
                        .build();
    }

    public void run(ApplicationArguments args) {
        if (client == null || !createBucket) return;
        try {
            client.headBucket(r -> r.bucket(bucket));
        } catch (S3Exception error) {
            if (error.statusCode() == 404) client.createBucket(r -> r.bucket(bucket));
            else throw error;
        }
    }

    public String status() {
        if (client == null) return "NOT_CONFIGURED";
        try {
            client.headBucket(r -> r.bucket(bucket));
            return "UP";
        } catch (Exception error) {
            return "DOWN";
        }
    }

    public URI presignUpload(String key) {
        requireClient();
        if (!key.startsWith("source/") || key.contains(".."))
            throw new IllegalArgumentException("Unsupported object key");
        return URI.create(
                presigner
                        .presignPutObject(
                                r ->
                                        r.signatureDuration(Duration.ofMinutes(10))
                                                .putObjectRequest(p -> p.bucket(bucket).key(key)))
                        .url()
                        .toString());
    }

    public boolean probe() {
        requireClient();
        String key = "bootstrap-check/" + UUID.randomUUID() + ".txt";
        byte[] expected =
                ("reform-storage-" + UUID.randomUUID())
                        .getBytes(java.nio.charset.StandardCharsets.UTF_8);
        try {
            client.putObject(r -> r.bucket(bucket).key(key), RequestBody.fromBytes(expected));
            return Arrays.equals(
                    expected,
                    client.getObjectAsBytes(r -> r.bucket(bucket).key(key)).asByteArray());
        } finally {
            client.deleteObject(r -> r.bucket(bucket).key(key));
        }
    }

    public void put(String key, byte[] data, String contentType) {
        requireClient();
        validateKey(key);
        client.putObject(
                r -> r.bucket(bucket).key(key).contentType(contentType),
                RequestBody.fromContentProvider(
                        () -> new ByteArrayInputStream(data), data.length, contentType));
    }

    public java.io.InputStream open(String key) {
        requireClient();
        validateKey(key);
        return client.getObject(r -> r.bucket(bucket).key(key));
    }

    public void put(
            String key,
            org.springframework.core.io.InputStreamSource source,
            long size,
            String contentType) {
        requireClient();
        validateKey(key);
        client.putObject(
                r -> r.bucket(bucket).key(key).contentType(contentType),
                RequestBody.fromContentProvider(
                        () -> {
                            try {
                                return source.getInputStream();
                            } catch (java.io.IOException e) {
                                throw new java.io.UncheckedIOException(e);
                            }
                        },
                        size,
                        contentType));
    }

    public byte[] get(String key) {
        requireClient();
        validateKey(key);
        return client.getObjectAsBytes(r -> r.bucket(bucket).key(key)).asByteArray();
    }

    public void delete(String key) {
        requireClient();
        validateKey(key);
        client.deleteObject(r -> r.bucket(bucket).key(key));
    }

    private void validateKey(String key) {
        if (key.isBlank() || key.contains("..") || key.startsWith("/") || key.contains("\\"))
            throw new IllegalArgumentException("Unsupported object key");
    }

    private void requireClient() {
        if (client == null) throw new IllegalStateException("Object storage not configured");
    }

    @PreDestroy
    public void close() {
        if (client != null) client.close();
        if (presigner != null) presigner.close();
    }
}
