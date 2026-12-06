"""Public errors contain only fixed descriptions, never server responses or credentials."""


class CaptureError(Exception):
    code = "CAPTURE_ERROR"


class ConfigurationError(CaptureError):
    code = "CONFIGURATION"


class FileChanged(CaptureError):
    code = "FILE_CHANGED"


class UnsafeFile(CaptureError):
    code = "UNSAFE_FILE"


class RetryLater(CaptureError):
    code = "CONNECTION"


class StopSync(CaptureError):
    def __init__(self, code: str, message: str):
        self.code = code
        super().__init__(message)
