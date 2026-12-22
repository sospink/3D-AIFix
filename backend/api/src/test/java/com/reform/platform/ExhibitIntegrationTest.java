package com.reform.platform;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.reform.platform.modules.exhibit.domain.ExhibitScene;
import com.reform.platform.modules.exhibit.dto.ExhibitCommands.*;
import com.reform.platform.modules.exhibit.service.ExhibitService;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.server.ResponseStatusException;

@SpringBootTest(
        classes = {AifixApplication.class, WorkflowIntegrationTest.Storage.class},
        properties = {
            "EXHIBIT_PILOT_PROJECTS=former-pilot",
            "EXHIBIT_PROJECTS=former-pilot",
            "EXHIBIT_ENABLED=true",
            "EXHIBIT_TOKENHUB_KEY=test",
            "app.exhibit.tick-ms=3600000"
        })
@AutoConfigureMockMvc
@ActiveProfiles("test")
class ExhibitIntegrationTest {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate db;
    @Autowired ExhibitService versions;

    @Test
    void inventorySeparatesArchivedDeliveryFromPreviewAndProtectsDrafts() throws Exception {
        db.update(
                "INSERT INTO asset_files(id,asset_id,version_id,file_role,original_name,format_name,byte_size,sha256,object_key,published,created_at) VALUES('full','a','candidate','candidate','full.obj','obj',150,'hash2','assets/p/full',TRUE,CURRENT_TIMESTAMP)");
        String path = "/api/v1/archives/arch/model-files";
        mvc.perform(get(path).with(user("viewer")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.textureSource.fileId").value("preview"))
                .andExpect(jsonPath("$.data.display.bytes").value(5))
                .andExpect(jsonPath("$.data.delivery.fileId").value("full"))
                .andExpect(jsonPath("$.data.delivery.bytes").value(150));
        var draft = versions.create("arch", "editor");
        mvc.perform(get(path).param("exhibitId", draft.id()).with(user("viewer")))
                .andExpect(status().isNotFound());
        mvc.perform(get(path).with(user("bob"))).andExpect(status().isNotFound());
    }

    @Autowired com.reform.platform.modules.exhibit.service.ExhibitStageService stages;

    @BeforeEach
    void setup() {
        TestFixtures.reset(db);
        db.update(
                "INSERT INTO projects(id,owner_username,name,description,created_at) VALUES('p','alice','展厅测试','',CURRENT_TIMESTAMP)");
        for (var name : new String[] {"editor", "reviewer", "viewer"})
            db.update(
                    "INSERT INTO project_members(project_id,username,member_role) VALUES('p',?,?)",
                    name,
                    name.toUpperCase());
        db.update(
                "INSERT INTO assets(id,project_id,name,units,up_axis,status,created_by,created_at,updated_at) VALUES('a','p','测试托盘','m','Y','ARCHIVED','alice',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)");
        db.update(
                "INSERT INTO archives(id,asset_id,project_id,version_id,decision_id,manifest_json,created_by,created_at) VALUES('arch','a','p','candidate','decision','{}','alice',CURRENT_TIMESTAMP)");
        db.update(
                "INSERT INTO asset_files(id,asset_id,version_id,file_role,original_name,format_name,byte_size,sha256,object_key,published,created_at) VALUES('preview','a','candidate','preview','candidate.glb','glb',5,'hash','assets/p/preview',TRUE,CURRENT_TIMESTAMP)");
    }

    @Test
    void previouslyUnlistedProjectCanQueueButRevokedEditorCannotSubmit() {
        var draft = versions.create("arch", "editor");
        var request =
                new com.reform.platform.modules.exhibit.dto.ExhibitStageProtocol.Submit(
                        draft.revision(),
                        java.util.UUID.randomUUID().toString(),
                        "MOTION",
                        "行走",
                        null,
                        true);
        assertEquals("CHECKING", stages.submit(draft.id(), "editor", request).status());
        db.update("DELETE FROM project_members WHERE project_id='p' AND username='editor'");
        assertThrows(
                ResponseStatusException.class, () -> stages.submit(draft.id(), "editor", request));
    }

    @Test
    void publicationPageKeepsTheRestoredHeadAndPersonalDraftOutsideTheRequestedPage() {
        var first = versions.create("arch", "editor");
        versions.release(first.id(), "editor", new Release(0, 0), false);
        for (int i = 1; i <= 10; i++) {
            var next = versions.create("arch", "editor");
            versions.release(next.id(), "editor", new Release(0, i), false);
        }
        versions.release(first.id(), "editor", new Release(1, 11), true);
        var draft = versions.create("arch", "editor");
        var a = versions.list("arch", "editor", 1, 4);
        var b = versions.list("arch", "editor", 2, 4);
        var c = versions.list("arch", "viewer", 3, 4);
        assertEquals(11, a.total());
        assertEquals(draft.id(), b.draft().id());
        assertNull(c.draft());
        assertEquals(first.id(), a.currentVersion().id());
        assertEquals(4, a.versions().size());
        assertEquals(3, c.versions().size());
        assertEquals(
                11,
                java.util.stream.Stream.of(a, b, c)
                        .flatMap(p -> p.versions().stream())
                        .map(v -> v.id())
                        .distinct()
                        .count());
        assertThrows(ResponseStatusException.class, () -> versions.list("arch", "viewer", 0, 4));
    }

    @Test
    void draftIsPersonalAndReleaseRemainsPinnedAcrossRefreshAndRollback() {
        var own = versions.create("arch", "editor");
        assertEquals(own.id(), versions.create("arch", "editor").id());
        assertEquals(own.id(), versions.lookup("p", "candidate", "editor").draftId());
        assertNull(versions.list("arch", "viewer").draft());
        assertNull(versions.list("arch", "reviewer").draft());
        assertThrows(ResponseStatusException.class, () -> versions.get(own.id(), "viewer"));
        assertThrows(
                ResponseStatusException.class,
                () -> versions.edit(own.id(), "alice", new Edit(0, "偷改", "STATIC", null)));
        assertThrows(
                ResponseStatusException.class,
                () -> versions.edit(own.id(), "editor", new Edit(0, "动画", "ANIMATION", null)));
        var d = versions.edit(own.id(), "editor", new Edit(0, "转台", "TURNTABLE", null));
        assertThrows(
                ResponseStatusException.class,
                () -> versions.edit(d.id(), "editor", new Edit(0, "过时", "STATIC", null)));
        assertEquals(
                d.id(), versions.release(d.id(), "editor", new Release(1, 0), false).currentId());
        assertEquals(
                1, versions.release(d.id(), "editor", new Release(1, 0), false).headRevision());
        var second = versions.create("arch", "editor");
        assertEquals("转台", second.title());
        assertEquals(d.id(), versions.list("arch", "viewer").currentId());
        assertEquals(
                second.id(),
                versions.release(second.id(), "editor", new Release(0, 1), false).currentId());
        assertThrows(
                ResponseStatusException.class,
                () -> versions.release(d.id(), "editor", new Release(2, 1), true));
        assertEquals(
                d.id(), versions.release(d.id(), "editor", new Release(2, 2), true).currentId());
        assertEquals(2, versions.list("arch", "reviewer").versions().size());
        assertEquals(
                "{}",
                db.queryForObject(
                        "SELECT manifest_json FROM archives WHERE id='arch'", String.class));
    }

    @Test
    void releasePinsTheCameraAndKitToThePublishedVersion() {
        var v = versions.create("arch", "editor");
        var eye = new ExhibitScene.Point(-3.0, 2.1, 4.5);
        var target = new ExhibitScene.Point(0.0, .65, .05);
        var camera = new ExhibitScene.Camera(eye, target, 39d);
        assertThrows(
                ResponseStatusException.class,
                () ->
                        versions.release(
                                v.id(),
                                "editor",
                                new Release(0, 0, new ExhibitScene.Camera(eye, target, 180d)),
                                false));
        versions.release(v.id(), "editor", new Release(0, 0, camera), false);
        ExhibitScene exhibit = versions.list("arch", "viewer").versions().getFirst().scene();
        assertEquals(camera, exhibit.camera());
        assertEquals(1, exhibit.kitVersion());
        assertEquals("DAYLIGHT", exhibit.preset());
        assertEquals(exhibit, versions.create("arch", "editor").scene());
    }

    @Test
    void contentRequiresCurrentProjectCategoryAndPublishedVersion() throws Exception {
        var v = versions.create("arch", "alice");
        var image = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(2, 2, BufferedImage.TYPE_INT_RGB), "png", image);
        var cover = versions.attachGenerated(v.id(), "alice", 0, "COVER", image.toByteArray());
        String path = cover.coverUrl();
        mvc.perform(get(path).with(user("viewer"))).andExpect(status().isNotFound());
        versions.release(v.id(), "alice", new Release(1, 0), false);
        mvc.perform(get(path).with(user("viewer")))
                .andExpect(status().isOk())
                .andExpect(content().bytes(image.toByteArray()));
        mvc.perform(get(path).with(user("bob"))).andExpect(status().isNotFound());
        mvc.perform(post("/api/v1/archives/arch/exhibits").with(user("viewer")).with(csrf()))
                .andExpect(status().isForbidden());
        db.update("DELETE FROM project_members WHERE project_id='p' AND username='viewer'");
        mvc.perform(get(path).with(user("viewer"))).andExpect(status().isNotFound());
    }

    @Test
    void disabledOperatorCannotDeliverAResultOrReadAStageInput() {
        var v = versions.create("arch", "editor");
        db.update("UPDATE app_users SET enabled=false WHERE username='editor'");
        assertThrows(
                ResponseStatusException.class, () -> versions.authorizeDraft(v.id(), "editor", 0));
        assertThrows(
                ResponseStatusException.class,
                () -> versions.readInput(v.id(), "editor", 0, "SOURCE"));
    }

    @Test
    void archivedProjectAndCorruptUploadFailWithoutRevisionChange() {
        var v = versions.create("arch", "alice");
        assertThrows(
                ResponseStatusException.class,
                () -> versions.attachGenerated(v.id(), "alice", 0, "MODEL", new byte[] {1, 2, 3}));
        assertEquals(0, versions.get(v.id(), "alice").revision());
        db.update("UPDATE projects SET status='ARCHIVED' WHERE id='p'");
        assertThrows(
                ResponseStatusException.class,
                () -> versions.release(v.id(), "alice", new Release(0, 0), false));
        assertNull(versions.list("arch", "viewer").currentId());
    }
}
