package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.reform.platform.modules.system.entity.MonitorSample;
import com.reform.platform.modules.system.mapper.PlatformMonitorMapper;
import com.reform.platform.modules.system.service.AdminOverviewService;
import com.reform.platform.modules.system.service.PlatformMonitorSampler;
import com.reform.platform.modules.system.service.PlatformRequestMetrics;
import java.time.LocalDate;
import java.time.ZoneId;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest(classes = {AifixApplication.class, WorkflowIntegrationTest.Storage.class})
@AutoConfigureMockMvc
@ActiveProfiles("test")
class AdminOverviewIntegrationTest {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;
    @Autowired PlatformMonitorMapper samples;
    @Autowired AdminOverviewService overview;
    @Autowired PlatformMonitorSampler sampler;
    @Autowired PlatformRequestMetrics requests;

    @BeforeEach
    void reset() {
        TestFixtures.reset(db);
        db.update("DELETE FROM platform_monitor_samples");
        requests.drain();
    }

    @Test
    void adminOnlyAndCurrentAccountState() throws Exception {
        mvc.perform(get("/api/v1/system/admin/overview")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/system/admin/overview").with(user("alice").roles("ADMIN")))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/v1/system/admin/overview").with(user("admin").roles("ADMIN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.scope").value("API_HOST"));
        db.update("UPDATE app_users SET enabled=false WHERE username='admin'");
        mvc.perform(get("/api/v1/system/admin/overview").with(user("admin").roles("ADMIN")))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void unsupportedPeriodsRejected() throws Exception {
        mvc.perform(
                        get("/api/v1/system/admin/overview?days=365")
                                .with(user("admin").roles("ADMIN")))
                .andExpect(status().isBadRequest());
        mvc.perform(
                        get("/api/v1/system/admin/overview?days=invalid")
                                .with(user("admin").roles("ADMIN")))
                .andExpect(status().isBadRequest());
    }

    @Test
    void recentChangesRemainReachableBeyondOldTwentyRowLimit() throws Exception {
        for (int i = 0; i < 27; i++) {
            db.update(
                    "INSERT INTO audit_events(actor,action_name,resource_id) VALUES('admin','USER_UPDATED',?)",
                    "changed-" + i);
        }
        var first = overview.get(7, "admin", 1, 1, 8);
        int total = Math.toIntExact(first.metrics().attentionTotal());
        assertTrue(total >= 27);
        var ids = new java.util.HashSet<String>();
        for (int page = 1; (page - 1) * 8 < total; page++) {
            var view = overview.get(7, "admin", 1, page, 8);
            assertEquals(total, view.metrics().attentionTotal());
            assertEquals(Math.min(8, total - (page - 1) * 8), view.attention().size());
            for (var row : view.attention()) assertTrue(ids.add(row.id()));
        }
        mvc.perform(
                        get("/api/v1/system/admin/overview?attentionPage=0")
                                .with(user("admin").roles("ADMIN")))
                .andExpect(status().isBadRequest());
    }

    @Test
    void missingHistoryStaysNullAndThirtyDaysAreBounded() {
        var data = overview.get(30, "admin");
        assertEquals(30, data.series().size());
        assertTrue(
                data.series().stream()
                        .allMatch(
                                point ->
                                        point.cpuPercent() == null
                                                && point.apiRequests() == null
                                                && point.samples() == 0));
        assertNull(data.firstSampleAt());
        assertEquals(6, data.metrics().enabledAccounts());
    }

    @Test
    void businessMidnightAndActualDailyAggregates() {
        var today = LocalDate.now(ZoneId.of("Asia/Shanghai"));
        long midnight = today.atStartOfDay(ZoneId.of("Asia/Shanghai")).toInstant().toEpochMilli();
        samples.insert(new MonitorSample(midnight - 1000, 20.0, 40.0, 40L, 100L, 80, 2, 3, 1));
        samples.insert(new MonitorSample(midnight + 1000, 40.0, 50.0, 50L, 100L, 100, 3, 5, 1));
        var data = overview.get(7, "admin");
        assertEquals(20.0, data.series().get(5).cpuPercent());
        assertEquals(40.0, data.series().get(6).cpuPercent());
        assertEquals(5L, data.series().get(6).apiRequests());
        assertEquals(1L, data.series().get(6).apiErrors());
        assertEquals(100L, data.series().get(6).storageBytes());
    }

    @Test
    void requestCountersAtomicAndRestorable() {
        requests.record(false);
        requests.record(true);
        var drained = requests.drain();
        assertEquals(2, drained.requests());
        assertEquals(1, drained.errors());
        requests.restore(drained);
        assertEquals(drained, requests.drain());
        assertEquals(0, requests.drain().requests());
    }

    @Test
    void currentJvmAllocationsRemainSeparateFromHostHistory() {
        var data = overview.get(7, "admin");
        var memory = data.jvmMemory();
        assertEquals("API_JVM", memory.scope());
        assertTrue(memory.heapUsedBytes() >= 0);
        assertTrue(memory.heapCommittedBytes() >= memory.heapUsedBytes());
        assertTrue(
                memory.heapMaxBytes() == null
                        || memory.heapMaxBytes() >= memory.heapCommittedBytes());
        assertTrue(memory.nonHeapUsedBytes() >= 0);
        assertTrue(data.series().stream().allMatch(point -> point.memoryPercent() == null));
    }

    @Test
    void recentSamplesAreRealChronologicalAndBounded() {
        long now = java.time.Instant.now().toEpochMilli() / 60000 * 60000;
        for (int i = 0; i < 65; i++) {
            samples.insert(
                    new MonitorSample(now - i * 60000L, (double) i, null, null, null, i, i, i, 0));
        }
        var data = overview.get(7, "admin");
        assertEquals(60, data.recentSeries().size());
        assertEquals(59.0, data.recentSeries().getFirst().cpuPercent());
        assertEquals(0.0, data.recentSeries().getLast().cpuPercent());
        assertNull(data.recentSeries().getLast().memoryPercent());
        assertTrue(
                data.recentSeries()
                                .getFirst()
                                .date()
                                .compareTo(data.recentSeries().getLast().date())
                        < 0);
    }

    @Test
    void realHostObservationIsPersistedOncePerMinute() {
        sampler.sample();
        sampler.sample();
        assertEquals(1, samples.selectCount(null));
        var data = overview.get(7, "admin");
        assertNotNull(data.lastSampleAt());
        var current = data.series().get(6);
        assertEquals(1, current.samples());
        if (current.cpuPercent() != null)
            assertTrue(current.cpuPercent() >= 0 && current.cpuPercent() <= 100);
    }

    @Test
    void overviewHasNoTokensOrRawAuditDetails() throws Exception {
        String body =
                mvc.perform(get("/api/v1/system/admin/overview").with(user("admin").roles("ADMIN")))
                        .andReturn()
                        .getResponse()
                        .getContentAsString();
        assertFalse(body.contains("test-worker-token"));
        assertFalse(body.contains("test-harness-token"));
        assertFalse(body.contains("password_hash"));
        assertFalse(body.contains("lease_token"));
    }
}
