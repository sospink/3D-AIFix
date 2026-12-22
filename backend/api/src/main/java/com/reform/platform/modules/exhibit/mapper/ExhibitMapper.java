package com.reform.platform.modules.exhibit.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.reform.platform.modules.exhibit.entity.ExhibitRow;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface ExhibitMapper extends BaseMapper<ExhibitRow> {
    record Source(
            String archiveId,
            String projectId,
            String sourceVersionId,
            String title,
            String previewId,
            String objectKey) {}

    record Head(String archiveId, String currentId, int revision) {}

    Source source(@Param("id") String id);

    record ModelFile(
            String id,
            String role,
            String format,
            String objectKey,
            long byteSize,
            String sha256) {}

    List<ModelFile> adoptedFiles(@Param("archiveId") String archiveId);

    Head head(@Param("id") String id);

    String lookup(@Param("projectId") String projectId, @Param("versionId") String versionId);

    ExhibitRow draft(@Param("id") String id, @Param("actor") String actor);

    List<ExhibitRow> published(
            @Param("id") String id, @Param("size") int size, @Param("offset") int offset);

    long countPublished(String id);

    int insertHead(@Param("id") String id);

    int advanceHead(
            @Param("id") String id,
            @Param("current") String current,
            @Param("revision") int revision);

    int saveDraft(@Param("row") ExhibitRow row, @Param("revision") int revision);

    int freeze(
            @Param("id") String id,
            @Param("revision") int revision,
            @Param("sceneJson") String sceneJson);
}
