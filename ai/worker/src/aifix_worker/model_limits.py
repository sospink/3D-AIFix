"""Source limits are format-specific. Outputs have room for verified patches."""

STANDARD_INPUT_BYTES = 200 * 1024 * 1024
MAX_INPUT_BYTES = 256 * 1024 * 1024
MAX_GENERATED_BYTES = 512 * 1024 * 1024
MAX_CANDIDATE_FACES = 5_060_000
MAX_DENSE_VERTICES = 5_100_000


def source_byte_limit(fmt):
    return MAX_INPUT_BYTES if fmt.lower().lstrip(".") in ("glb", "stl") else STANDARD_INPUT_BYTES
