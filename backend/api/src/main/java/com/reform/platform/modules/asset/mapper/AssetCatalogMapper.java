package com.reform.platform.modules.asset.mapper;

import java.util.List;
import java.util.Map;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

/** Filter and join summaries in SQL; file records are fetched once for the page. */
@Mapper
public interface AssetCatalogMapper {
    long count(
            @Param("projectId") String projectId,
            @Param("pattern") String pattern,
            @Param("source") String source,
            @Param("stage") String stage);

    List<Map<String, Object>> page(
            @Param("projectId") String projectId,
            @Param("pattern") String pattern,
            @Param("source") String source,
            @Param("stage") String stage,
            @Param("limit") int limit,
            @Param("offset") int offset);

    List<Map<String, Object>> files(@Param("versions") List<String> versions);
}
