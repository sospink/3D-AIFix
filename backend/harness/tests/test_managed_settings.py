import json
import os

from aifix_harness.managed_settings import load_model_settings
from aifix_harness.runner import child_environment


def test_saved_endpoint_requires_its_own_key_even_with_old_environment(tmp_path, monkeypatch):
    folder = tmp_path / "model"
    folder.mkdir()
    monkeypatch.setenv("AIFIX_SETTINGS_DIR", str(tmp_path))
    monkeypatch.setenv("HARNESS_PROVIDER", "deepseek")
    monkeypatch.setenv("AI_PROXY_API_KEY", "unrelated-endpoint")
    monkeypatch.setenv("DEEPSEEK_API_KEY", "old-native")
    settings = {
        "HARNESS_ENABLED": "true",
        "AI_PROXY_BASE_URL": "https://tokenhub.tencentmaas.com/v1",
        "AI_PROXY_MODEL": "deepseek/deepseek-flash",
    }
    target = folder / "model.json"
    target.write_text(json.dumps(settings))
    load_model_settings()
    assert os.environ["HARNESS_PROVIDER"] == "proxy"
    assert not os.environ["AI_PROXY_API_KEY"]
    target.write_text(json.dumps(settings | {"AI_PROXY_API_KEY": "bound-to-tokenhub"}))
    load_model_settings()
    env = child_environment(str(tmp_path))
    assert env["AI_PROXY_API_KEY"] == "bound-to-tokenhub"
    assert all(not name.startswith("DEEPSEEK_") for name in env)
    target.write_text(json.dumps(settings | {"HARNESS_PROVIDER": "deepseek"}))
    load_model_settings()
    assert not os.environ["AI_PROXY_API_KEY"] and not os.environ["AI_PROXY_BASE_URL"]
