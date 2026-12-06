"""Bounded, separate contracts for human-reviewed reference-image observations."""
import base64
from datetime import datetime
import hashlib
import json
import struct
from typing import Annotated, Literal

from pydantic import Field, StringConstraints, field_validator, model_validator

from .contracts import StrictModel

MAX_IMAGE_BYTES = 384 * 1024
MAX_IMAGE_DIMENSION = 768
SHA = Annotated[str, StringConstraints(pattern=r"^[a-f0-9]{64}$")]
SHORT_ID = Annotated[str, StringConstraints(min_length=1, max_length=100)]
VISION_TEXT = Annotated[str, StringConstraints(min_length=1, max_length=500)]


class VisionTaskInput(StrictModel):
    requestId: SHORT_ID
    projectId: SHORT_ID
    assetId: SHORT_ID
    assetVersionId: SHORT_ID
    referenceId: SHORT_ID
    sourceSha256: SHA
    contextRevision: int = Field(ge=0)
    provider: Literal["proxy"]
    model: str = Field(min_length=1, max_length=120)
    consentAt: str = Field(min_length=1, max_length=64)
    evidenceSource: Literal["USER_PROVIDED_REFERENCE_IMAGE"]

    @field_validator("consentAt")
    @classmethod
    def consent_timestamp_has_zone(cls, value):
        timestamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if timestamp.tzinfo is None:
            raise ValueError("VISION_CONSENT_TIMESTAMP_REQUIRES_ZONE")
        return value


def jpeg_dimensions(raw: bytes):
    if not raw.startswith(b"\xff\xd8") or not raw.endswith(b"\xff\xd9"):
        raise ValueError("INVALID_NORMALIZED_JPEG")
    offset = 2
    while offset + 4 <= len(raw):
        if raw[offset] != 0xff:
            raise ValueError("INVALID_NORMALIZED_JPEG")
        while offset < len(raw) and raw[offset] == 0xff:
            offset += 1
        if offset >= len(raw):
            break
        marker = raw[offset]
        offset += 1
        if marker in (0xd8, 0xd9, 0xda, 0x00) or 0xd0 <= marker <= 0xd7:
            raise ValueError("NORMALIZED_JPEG_FRAME_REQUIRED")
        if offset + 2 > len(raw):
            break
        length = struct.unpack_from(">H", raw, offset)[0]
        if length < 2 or offset + length > len(raw):
            raise ValueError("INVALID_NORMALIZED_JPEG")
        if marker in (0xc0, 0xc1, 0xc2):
            if length < 8:
                raise ValueError("INVALID_NORMALIZED_JPEG_FRAME")
            height, width = struct.unpack_from(">HH", raw, offset + 3)
            if not (1 <= width <= MAX_IMAGE_DIMENSION and 1 <= height <= MAX_IMAGE_DIMENSION):
                raise ValueError("NORMALIZED_IMAGE_DIMENSION_LIMIT")
            return width, height
        offset += length
    raise ValueError("NORMALIZED_JPEG_FRAME_REQUIRED")


class VisionImage(StrictModel):
    normalizedSha256: SHA
    mimeType: Literal["image/jpeg"]
    byteSize: int = Field(gt=0, le=MAX_IMAGE_BYTES)
    width: int = Field(gt=0, le=MAX_IMAGE_DIMENSION)
    height: int = Field(gt=0, le=MAX_IMAGE_DIMENSION)
    imageBase64: str = Field(min_length=1, max_length=MAX_IMAGE_BYTES * 4 // 3)

    @model_validator(mode="after")
    def actual_image_matches_metadata(self):
        raw = base64.b64decode(self.imageBase64, validate=True)
        if len(raw) != self.byteSize or hashlib.sha256(raw).hexdigest() != self.normalizedSha256:
            raise ValueError("NORMALIZED_IMAGE_BYTES_OR_SHA_MISMATCH")
        if jpeg_dimensions(raw) != (self.width, self.height):
            raise ValueError("NORMALIZED_IMAGE_DIMENSIONS_MISMATCH")
        return self


class VisionInput(StrictModel):
    task: VisionTaskInput
    image: VisionImage


class VisionObservation(StrictModel):
    observations: list[VISION_TEXT] = Field(min_length=1, max_length=6)
    uncertainties: list[VISION_TEXT] = Field(max_length=6)
    limitations: list[VISION_TEXT] = Field(min_length=1, max_length=6)

    @field_validator("observations", "uncertainties", "limitations")
    @classmethod
    def nonblank_entries(cls, values):
        if any(not value.strip() for value in values):
            raise ValueError("BLANK_VISION_OBSERVATION")
        return values


def parse_observation(encoded: str):
    if not isinstance(encoded, str) or len(encoded.encode()) > 65536:
        raise ValueError("VISION_OUTPUT_LIMIT")

    def unique_fields(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError("DUPLICATE_VISION_FIELD")
            result[key] = value
        return result

    return VisionObservation.model_validate(
        json.loads(encoded, object_pairs_hook=unique_fields)).model_dump()


def image_from_response(task: VisionTaskInput, raw: bytes, headers):
    if not 0 < len(raw) <= MAX_IMAGE_BYTES:
        raise ValueError("NORMALIZED_IMAGE_BYTE_LIMIT")
    if headers.get("content-type", "").split(";", 1)[0].strip().lower() != "image/jpeg":
        raise ValueError("NORMALIZED_JPEG_REQUIRED")
    if headers.get("x-source-sha256") != task.sourceSha256:
        raise ValueError("REFERENCE_SOURCE_SHA_MISMATCH")
    return VisionImage.model_validate({
        "normalizedSha256": headers.get("x-image-sha256"), "mimeType": "image/jpeg",
        "byteSize": len(raw), "width": int(headers.get("x-image-width", "0")),
        "height": int(headers.get("x-image-height", "0")),
        "imageBase64": base64.b64encode(raw).decode(),
    })


def vision_result(task: VisionTaskInput, image: VisionImage, observation: dict):
    # Transport contains no image bytes, data URI, content URL, filename or tool trace.
    checked = VisionObservation.model_validate(observation).model_dump()
    return {
        "kind": "REFERENCE_VISION", "requestId": task.requestId,
        "assetVersionId": task.assetVersionId, "referenceId": task.referenceId,
        "sourceSha256": task.sourceSha256, "normalizedSha256": image.normalizedSha256,
        "provider": task.provider, "model": task.model, "result": checked,
    }
