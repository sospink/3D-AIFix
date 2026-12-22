package com.reform.platform.modules.exhibit.service;

import com.reform.platform.modules.exhibit.entity.ExhibitStage;
import jakarta.annotation.PreDestroy;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

@Component
public class ExhibitDispatcher {
    private final ExhibitStageService stages;
    private final ExhibitProvider provider;
    private final ExhibitCosTransfer cos;
    private final ExhibitCloudSettings settings;
    private final ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor();
    private final AtomicInteger busy = new AtomicInteger();

    public ExhibitDispatcher(
            ExhibitStageService stages,
            ExhibitProvider provider,
            ExhibitCosTransfer cos,
            ExhibitCloudSettings settings) {
        this.stages = stages;
        this.provider = provider;
        this.cos = cos;
        this.settings = settings;
    }

    @PreDestroy
    void stop() {
        executor.shutdownNow();
    }

    @Scheduled(fixedDelayString = "${app.exhibit.tick-ms:1500}")
    public void tick() {
        if (busy.get() >= settings.concurrency()) return;
        var r = stages.claim(false);
        if (r == null) return;
        busy.incrementAndGet();
        executor.execute(
                () -> {
                    try {
                        process(r);
                    } finally {
                        busy.decrementAndGet();
                    }
                });
    }

    void process(ExhibitStage r) {
        try {
            // A mode switch never converts an existing supplier ticket into a preset or vice versa.
            if (r.preset != settings.preset()) return;
            if (r.preset) {
                preset(r);
                return;
            }
            if (r.status.equals("POLLING")) {
                stages.receipt(r, provider.query(r.kind, r.providerId));
                return;
            }
            if (r.status.equals("TRANSFERRING")) {
                var bytes = download(r);
                if (r.kind.equals("MOTION")) stages.persistMotion(r, bytes);
                else stages.complete(r, bytes);
                return;
            }
            byte[] ref = null;
            String sourceUrl = null, referenceUrl = null;
            if (r.kind.equals("TEXTURE") || r.kind.equals("REFERENCE"))
                ref = stages.input(r, "REFERENCE");
            if (ref != null) r.referenceSha256 = ExhibitStageService.digest(ref);
            if (r.kind.equals("MOTION") || r.kind.equals("TEXTURE")) {
                byte[] source = stages.input(r, "SOURCE");
                r.sourceSha256 = ExhibitStageService.digest(source);
                if (r.kind.equals("MOTION")) {
                    if (!r.sourceSha256.equals(
                            "b63bd28f5a731886b018f1bf462f67fa505eb72e45ffd8a46b36e0550f521e97"))
                        throw new ExhibitCloudException("BINDING_REQUIRED", false);
                } else {
                    if (source.length >= 50_000_000)
                        throw new ExhibitCloudException("SOURCE_EXCEEDS_PROVIDER_LIMIT", false);
                    source = TextureGlb.prepare(source);
                    sourceUrl = cos.put(r.id, "source.glb", "model/gltf-binary", source);
                    referenceUrl = cos.put(r.id, "reference", ExhibitProvider.imageType(ref), ref);
                }
            }
            stages.beforeSubmit(r);
            stages.receipt(r, provider.submit(r.kind, r.prompt, ref, sourceUrl, referenceUrl));
        } catch (ExhibitCloudException e) {
            fail(r, e.getMessage(), e.retryable);
        } catch (ExhibitCloudSettings.ConfigurationConflict e) {
            fail(r, e.code, false);
        } catch (ResponseStatusException e) {
            fail(r, "DRAFT_OR_ACCESS_CHANGED", false);
        } catch (Exception e) {
            fail(
                    r,
                    r.preset ? "PRESET_RENDER_FAILED" : "PROVIDER_OR_STORAGE_UNAVAILABLE",
                    !r.preset);
        }
    }

    private void preset(ExhibitStage stage) throws java.io.IOException {
        if (stage.kind.equals("SCENE")) {
            stages.completePreset(stage, null, PresetScene.select(stage.prompt));
            return;
        }
        byte[] data;
        if (stage.kind.equals("MOTION")) {
            byte[] model = stages.input(stage, "MODEL");
            stage.sourceSha256 = ExhibitStageService.digest(model);
            data = PresetModel.turntable(model);
        } else {
            byte[] reference = stages.input(stage, "REFERENCE");
            stage.referenceSha256 = ExhibitStageService.digest(reference);
            if (stage.kind.equals("REFERENCE")) {
                data = PresetFinish.fromPrompt(stage.prompt).reference(reference);
            } else if (stage.kind.equals("TEXTURE")) {
                byte[] source = stages.input(stage, "SOURCE");
                stage.sourceSha256 = ExhibitStageService.digest(source);
                data = PresetModel.finish(source, PresetFinish.matching(reference, stage.prompt));
            } else {
                throw new ExhibitCloudException("PRESET_KIND_UNSUPPORTED", false);
            }
        }
        stages.completePreset(stage, data, null);
    }

    private byte[] download(ExhibitStage stage) throws Exception {
        int limit = stage.kind.equals("REFERENCE") ? 8 * 1024 * 1024 : 128 * 1024 * 1024;
        try {
            return provider.download(stage.receipt, limit);
        } catch (ExhibitCloudException e) {
            if (stage.providerId == null
                    || stage.kind.equals("REFERENCE")
                    || !java.util.Set.of(
                                    "TRANSFER_HTTP_403", "TRANSFER_HTTP_404", "TRANSFER_HTTP_410")
                            .contains(e.getMessage())) throw e;
            var refreshed = provider.query(stage.kind, stage.providerId).receipt();
            if (refreshed == null || refreshed.equals(stage.receipt)) throw e;
            return provider.download(refreshed, limit);
        }
    }

    private void fail(ExhibitStage r, String code, boolean retry) {
        try {
            stages.problem(r, code, retry);
        } catch (ResponseStatusException ignored) {
            /* Cancellation or a newer lease owns the result. */
        }
    }
}
