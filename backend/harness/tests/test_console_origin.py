import pytest

from aifix_harness.console_origin import LOCAL_ORIGINS, console_hosts, console_origins


def test_default_console_origin_remains_local(monkeypatch):
    monkeypatch.delenv("HARNESS_PUBLIC_ORIGIN", raising=False)
    assert console_origins() == LOCAL_ORIGINS
    assert "evil.test:3000" not in console_hosts()


@pytest.mark.parametrize("origin", (
    "http://106.75.139.179:3000", "https://reform.example.test/",
))
def test_explicit_origin_extends_exact_allowlist(monkeypatch, origin):
    monkeypatch.setenv("HARNESS_PUBLIC_ORIGIN", origin)
    assert origin.rstrip("/") in console_origins()
    assert LOCAL_ORIGINS <= console_origins()
    assert "evil.test" not in console_hosts()


@pytest.mark.parametrize("origin", (
    "http://user:password@example.test", "http://*.example.test",
    "http://example.test/path", "http://example.test?token=value",
    "http://example.test#fragment", "ftp://example.test",
    "http://example.test:0", "http://example.test:99999", "http://",
    "http://example.test\nspoofed",
))
def test_invalid_deployment_origin_fails_closed(monkeypatch, origin):
    monkeypatch.setenv("HARNESS_PUBLIC_ORIGIN", origin)
    with pytest.raises(ValueError, match="INVALID_HARNESS_PUBLIC_ORIGIN"):
        console_origins()
