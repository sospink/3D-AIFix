package com.reform.platform.modules.asset.domain;

import com.reform.platform.common.Values;
import java.util.Map;

/** Identities of the unmodified demonstration inputs. Names and project ids are never selectors. */
public final class ScanPreset {
    private ScanPreset() {}

    public static final String TORSO =
            "01f6548e0a70b24883a63f2dc0e847972aeb4a76060fe7feba9671d64af41621";
    public static final String ARM =
            "a997d8fd6e0e66faeae56d8b6d0814d7714cc007eff9e20c5741f58cb6196cc3";
    public static final String ASSEMBLY =
            "caec97d102fdb7889157024f30f9d2fb7326b857be91e72498e3dbe182e2fbef";
    public static final Map<String, String> INPUTS =
            Map.of("torsoSha256", TORSO, "fragmentSha256", ARM, "assemblySha256", ASSEMBLY);

    public static String role(Map<String, Object> analysis) {
        String source = String.valueOf(Values.object(analysis.get("source")).get("sha256"));
        if (ASSEMBLY.equals(source)
                || (TORSO.equals(source) && INPUTS.equals(analysis.get("presetAssembly"))))
            return "joined";
        if (TORSO.equals(source)) return "torso";
        return ARM.equals(source) ? "arm" : "";
    }
}
