"""Match a proposed execution parameter tree to one measured alternative."""

import math
import re
from pydantic import BaseModel, ConfigDict, Field, model_validator
from typing import Literal

Method = Literal[
    "planar_patch_v1",
    "cylindrical_patch_v1",
    "radial_shell_patch_v1",
    "freeform_patch_v1",
    "mirror_patch_v1",
    "local_symmetry_patch_v1",
    "multi_boundary_patch_v1",
    "topology_cleanup_v1",
]


def explicit_cap_goal(goal):
    """A full restoration request may explicitly override the measured donor with a cap."""
    for clause in re.split(r"[。！？，,;；\n]", goal.lower()):
        if re.search(r"(不要|禁止|不能|不可|不允许|do not|don't|never)", clause):
            continue
        if re.search(r"(仅|只|仅需|只需|只要|只做|只做一个|仅做)(用|做|需|要|求|进行)?(平面)?(封口|封闭|补洞|封洞)|平面封口即可|只需封住|cap only|only (?:cap|seal)|flat cap only", clause):
            return True
    return False
TUNABLE = {
    "freeform_patch_v1": {
        "freeform.smoothing": (0, 0.1),
        "freeform.maxDeviationMm": (0.01, 2),
        "freeform.targetEdgeMm": (0.2, 10),
    },
    "local_symmetry_patch_v1": {
        "localSymmetry.seamGapMm": (0.05, 2),
        "localSymmetry.transitionMm": (0.5, 20),
        "localSymmetry.collarTension": (0, 1),
    },
}


class Bounds(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    min: float = Field(allow_inf_nan=False)
    max: float = Field(allow_inf_nan=False)


class ParameterOption(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    strategy: Method
    parameters: dict
    parameterBounds: dict[str, Bounds] = Field(default_factory=dict, max_length=6)
    reason: str | None = Field(default=None, max_length=1000)

    @model_validator(mode="after")
    def supported_bounds(self):
        for path, bound in self.parameterBounds.items():
            limits = TUNABLE.get(self.strategy, {}).get(path)
            if not limits or not limits[0] <= bound.min <= bound.max <= limits[1]:
                raise ValueError("UNSUPPORTED_PARAMETER_RANGE")
            section, field = path.split(".")
            default = self.parameters.get(section, {}).get(field)
            if type(default) not in (int, float) or not bound.min <= default <= bound.max:
                raise ValueError("DEFAULT_OUTSIDE_MEASURED_RANGE")
        return self

    def matches(self, strategy, params):
        def compare(template, value, path):
            if path in self.parameterBounds:
                limit = self.parameterBounds[path]
                return (
                    type(value) in (int, float)
                    and math.isfinite(value)
                    and limit.min <= value <= limit.max
                )
            if isinstance(template, dict):
                return (
                    isinstance(value, dict)
                    and template.keys() == value.keys()
                    and all(
                        compare(item, value[key], (path + "." + key).strip("."))
                        for key, item in template.items()
                    )
                )
            if isinstance(template, list):
                return (
                    isinstance(value, list)
                    and len(template) == len(value)
                    and all(compare(a, b, path) for a, b in zip(template, value))
                )
            if type(template) in (int, float):
                return type(value) in (int, float) and template == value
            return type(template) is type(value) and template == value

        return self.strategy == strategy and compare(self.parameters, params, "")
