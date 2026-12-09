"""Load the administrator's endpoint, model and credential as a single configuration."""
import json
import os
from pathlib import Path

MODEL_FIELDS = ("AI_PROXY_BASE_URL", "AI_PROXY_MODEL", "AI_PROXY_API_KEY")


def load_model_settings():
    directory = Path(os.environ.get("AIFIX_SETTINGS_DIR", Path.home() / ".reform-aifix/settings"))
    file = directory / "model" / "model.json"
    if file.exists():
        saved = json.loads(file.read_text())
        if "HARNESS_ENABLED" in saved:
            os.environ["HARNESS_ENABLED"] = saved["HARNESS_ENABLED"]
        # Missing fields in a saved configuration must not inherit credentials or an
        # endpoint from the launcher. A former Messages configuration needs rebinding.
        compatible = saved.get("HARNESS_PROVIDER", "proxy") == "proxy"
        for key in MODEL_FIELDS:
            os.environ[key] = saved.get(key, "") if compatible else ""
    elif os.environ.get("HARNESS_PROVIDER", "proxy") != "proxy":
        for key in MODEL_FIELDS:
            os.environ.pop(key, None)
    os.environ["HARNESS_PROVIDER"] = "proxy"
