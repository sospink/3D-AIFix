package com.reform.platform.modules.exhibit.service;

import com.reform.platform.common.Values;
import java.net.URI;
import java.time.Duration;
import org.springframework.stereotype.Component;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.GetObjectRequest;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;

/** Tencent COS supplies temporary read URLs for the configured delivery prefix. */
@Component
public class ExhibitCosTransfer {
    private final ExhibitCloudSettings settings;

    public ExhibitCosTransfer(ExhibitCloudSettings settings) {
        this.settings = settings;
    }

    String put(String stageId, String name, String type, byte[] bytes) {
        var region = settings.require("EXHIBIT_COS_REGION");
        var bucket = settings.require("EXHIBIT_COS_BUCKET");
        var prefix = settings.require("EXHIBIT_COS_PREFIX").replaceAll("/+$", "");
        if (!region.matches("[a-z][a-z0-9-]{1,31}")
                || !bucket.matches("[a-z0-9-]+-[0-9]+")
                || !prefix.matches("[a-zA-Z0-9/_-]{1,140}")
                || prefix.startsWith("/")) throw Values.bad("COS 展示前缀或地域不正确");
        var credentials =
                StaticCredentialsProvider.create(
                        AwsBasicCredentials.create(
                                settings.require("EXHIBIT_COS_ACCESS_KEY"),
                                settings.require("EXHIBIT_COS_SECRET_KEY")));
        var endpoint = URI.create("https://cos." + region + ".myqcloud.com");
        String key = prefix + "/" + stageId + "/" + name;
        try (var client =
                        S3Client.builder()
                                .endpointOverride(endpoint)
                                .region(Region.of(region))
                                .credentialsProvider(credentials)
                                .httpClientBuilder(
                                        UrlConnectionHttpClient.builder()
                                                .connectionTimeout(Duration.ofSeconds(10))
                                                .socketTimeout(Duration.ofSeconds(70)))
                                .build();
                var signer =
                        S3Presigner.builder()
                                .endpointOverride(endpoint)
                                .region(Region.of(region))
                                .credentialsProvider(credentials)
                                .build()) {
            client.putObject(
                    PutObjectRequest.builder().bucket(bucket).key(key).contentType(type).build(),
                    RequestBody.fromBytes(bytes));
            return signer.presignGetObject(
                            r ->
                                    r.signatureDuration(Duration.ofHours(6))
                                            .getObjectRequest(
                                                    GetObjectRequest.builder()
                                                            .bucket(bucket)
                                                            .key(key)
                                                            .build()))
                    .url()
                    .toString();
        } catch (software.amazon.awssdk.services.s3.model.S3Exception e) {
            throw new ExhibitCloudException(
                    "COS_"
                            + ExhibitCloudException.code(
                                    e.awsErrorDetails() == null
                                            ? null
                                            : e.awsErrorDetails().errorCode()),
                    e.statusCode() == 429 || e.statusCode() >= 500);
        }
    }
}
