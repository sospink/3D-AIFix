"""Read the model settings saved by the administrator when this runner starts."""
import json
import os
from pathlib import Path

MODEL_FIELDS = ('HARNESS_ENABLED', 'HARNESS_PROVIDER', 'AI_PROXY_BASE_URL', 'AI_PROXY_MODEL',
                'AI_PROXY_API_KEY', 'DEEPSEEK_BASE_URL', 'DEEPSEEK_MODEL', 'DEEPSEEK_API_KEY')


def load_model_settings():
    directory = Path(os.environ.get('AIFIX_SETTINGS_DIR', Path.home() / '.reform-aifix/settings'))
    file = directory / 'model' / 'model.json'
    if not file.exists():
        return
    saved = json.loads(file.read_text())
    for key in MODEL_FIELDS:
        if key in saved:
            os.environ[key] = saved[key]
