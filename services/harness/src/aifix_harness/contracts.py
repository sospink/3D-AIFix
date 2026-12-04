import json
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field

HARNESS_VERSION = "0.2.3a3"
METHODS = [
    {"id": "planar_patch_v1", "state": "EXPERIMENTAL", "requires": "近似平面局部小孔"},
    {"id": "cylindrical_patch_v1", "state": "EXPERIMENTAL", "requires": "可拟合的圆柱侧壁"},
    {"id": "mirror_patch_v1", "state": "EXPERIMENTAL", "requires": "用户确认的对称面"},
    {"id": "manual_review", "state": "AVAILABLE", "requires": "证据不足或不满足方法前提"},
]


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class PlanInput(StrictModel):
    projectId: str = Field(min_length=1, max_length=64)
    assetVersionId: str = Field(min_length=1, max_length=100)
    goal: str = Field(min_length=1, max_length=2000)
    analysisSummary: str = Field(min_length=1, max_length=4000)
    evidenceSource: Literal["USER_PROVIDED_SUMMARY"]


class Draft(StrictModel):
    assetVersionId: str = Field(min_length=1, max_length=100)
    strategy: Literal["planar_patch_v1", "cylindrical_patch_v1", "mirror_patch_v1", "manual_review"]
    assumptions: list[str] = Field(min_length=1, max_length=10)
    requiresHumanConfirmation: Literal[True]
    usesGPU: Literal[False]
    candidateCount: int = Field(ge=1, le=3)
    rationale: str = Field(min_length=1, max_length=1500)


def parse_draft(text: str, asset_version_id: str) -> dict:
    """Only exact JSON is accepted; never repair malformed model output silently."""
    draft = Draft.model_validate(json.loads(text))
    if draft.assetVersionId != asset_version_id:
        raise ValueError("INPUT_VERSION_MISMATCH")
    if any(not item.strip() or len(item) > 500 for item in draft.assumptions):
        raise ValueError("INVALID_ASSUMPTIONS")
    return draft.model_dump()
