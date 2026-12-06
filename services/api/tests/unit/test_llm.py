"""Adaptadores de modelos de lenguaje (OF-1704), sin red: ``urlopen`` sustituido."""

from __future__ import annotations

import io
import json
import urllib.error
from typing import Any

import pytest

from openfinance.application.assistant import ModelError, ModelTool
from openfinance.domain.assistant import Message, Role, ToolAnswer, ToolRequest
from openfinance.infrastructure import llm
from openfinance.infrastructure.config import Settings

TOOLS = [ModelTool("accounts_list", "Cuentas", {"type": "object", "properties": {}})]


class Fake:
    def __init__(self, reply: Any = None, error: Exception | None = None) -> None:
        self.reply, self.error = reply, error
        self.requests: list[Any] = []

    def __call__(self, request: Any, timeout: float) -> Any:
        self.requests.append(request)
        if self.error:
            raise self.error
        return io.BytesIO(json.dumps(self.reply).encode())

    @property
    def body(self) -> dict[str, Any]:
        return json.loads(self.requests[-1].data)

    def header(self, name: str) -> str | None:
        return self.requests[-1].get_header(name.capitalize())


@pytest.fixture
def fake(monkeypatch):
    def install(reply: Any = None, error: Exception | None = None) -> Fake:
        f = Fake(reply, error)
        monkeypatch.setattr(llm, "_urlopen", f)
        return f

    return install


HISTORY = [
    Message(Role.USER, text="¿Cuánto tengo?"),
    Message(Role.ASSISTANT, calls=(ToolRequest("t1", "accounts_list", {}),)),
    Message(Role.TOOL, results=(ToolAnswer("t1", "accounts_list", "<tool_data>…", False),)),
]


def test_anthropic_request(fake):
    f = fake(
        {
            "content": [
                {"type": "thinking", "thinking": "", "signature": "s"},
                {"type": "text", "text": "Mirando."},
                {"type": "tool_use", "id": "t2", "name": "accounts_list", "input": {}},
            ],
            "stop_reason": "tool_use",
            "usage": {"input_tokens": 10, "output_tokens": 5, "cache_read_input_tokens": 2},
        }
    )
    model = llm.AnthropicModel("clave")
    reply = model.complete("sistema", HISTORY, TOOLS, 16_000)
    body = f.body
    assert body["model"] == "claude-opus-5-5" and body["max_tokens"] == 16_000
    assert body["system"] == "sistema" and body["tools"][0]["input_schema"]["type"] == "object"
    assert body["fallbacks"] == "default"
    assert "temperature" not in body
    assert f.header("x-api-key") == "clave"
    assert f.header("anthropic-version") == "2026-10-21"
    assert body["messages"][1]["content"][0]["type"] == "tool_use"
    assert body["messages"][2]["content"][0] == {
        "type": "tool_result", "tool_use_id": "t1", "content": "<tool_data>…", "is_error": False
    }  # fmt: skip
    assert reply.text == "Mirando." and reply.calls == (ToolRequest("t2", "accounts_list", {}),)
    assert (reply.input_tokens, reply.output_tokens) == (12, 5)
    # los bloques (con el razonamiento) se reenvían tal cual en el paso siguiente
    again = [*HISTORY, Message(Role.ASSISTANT, text=reply.text, calls=reply.calls, raw=reply.raw)]
    model.complete("sistema", again, TOOLS, 1_000)
    assert f.body["messages"][3]["content"][0] == {
        "type": "thinking", "thinking": "", "signature": "s"
    }  # fmt: skip


def test_anthropic_without_server_fallbacks_for_other_models(fake):
    f = fake({"content": [{"type": "text", "text": "ok"}], "usage": {}})
    llm.AnthropicModel("clave", "claude-haiku-5-5").complete("s", HISTORY[:1], TOOLS, 1_000)
    assert "fallbacks" not in f.body and f.header("anthropic-beta") is None


def test_anthropic_refusal(fake):
    fake({"content": [], "stop_reason": "refusal", "usage": {"output_tokens": 1}})
    reply = llm.AnthropicModel("clave").complete("s", HISTORY[:1], TOOLS, 1_000)
    assert reply.refused and reply.calls == ()


@pytest.mark.parametrize(
    ("code", "message"), [(401, "clave"), (429, "saturado"), (500, r"error \(500\)")]
)
def test_http_errors_become_model_errors(fake, code, message):
    fake(error=urllib.error.HTTPError("u", code, "x", {}, None))  # type: ignore[arg-type]
    with pytest.raises(ModelError, match=message):
        llm.AnthropicModel("clave").complete("s", HISTORY[:1], TOOLS, 1_000)


def test_unreachable_server(fake):
    fake(error=urllib.error.URLError("caído"))
    with pytest.raises(ModelError, match="contactar"):
        llm.OpenAICompatibleModel("http://ollama:11434/v1", "qwen").complete("s", [], TOOLS, 100)


def test_openai_compatible_request(fake):
    f = fake(
        {
            "choices": [
                {
                    "message": {
                        "content": None,
                        "tool_calls": [
                            {
                                "id": "c1",
                                "type": "function",
                                "function": {"name": "accounts_list", "arguments": "{}"},
                            }
                        ],
                    }
                }
            ],
            "usage": {"prompt_tokens": 30, "completion_tokens": 4},
        }
    )
    model = llm.OpenAICompatibleModel("http://ollama:11434/v1/", "qwen")
    reply = model.complete("sistema", HISTORY, TOOLS, 2_000)
    assert f.requests[-1].full_url == "http://ollama:11434/v1/chat/completions"
    messages = f.body["messages"]
    assert messages[0] == {"role": "system", "content": "sistema"}
    assert messages[2]["tool_calls"][0]["function"]["name"] == "accounts_list"
    assert messages[3] == {"role": "tool", "tool_call_id": "t1", "content": "<tool_data>…"}
    assert f.header("Authorization") is None
    assert reply.calls == (ToolRequest("c1", "accounts_list", {}),)
    assert (reply.input_tokens, reply.output_tokens) == (30, 4)


@pytest.mark.parametrize(
    ("url", "out"),
    [
        ("http://ollama:11434/v1", False),
        ("http://localhost:8080/v1", False),
        ("http://192.168.1.20:8000/v1", False),
        ("http://172.20.0.5/v1", False),
        ("http://[::1]:8080/v1", False),
        ("http://[fd00::20]/v1", False),
        ("https://api.example.com/v1", True),
        ("https://172.217.0.1/v1", True),
        ("https://[2a00:1450::1]/v1", True),
    ],
)
def test_a_local_model_keeps_data_at_home(url, out):
    assert llm.OpenAICompatibleModel(url, "m").sends_data_out is out


def test_configuration():
    assert llm.language_model(Settings()) is None
    model = llm.language_model(Settings(llm_provider="anthropic", llm_api_key="k"))
    assert isinstance(model, llm.AnthropicModel) and model.sends_data_out
    with pytest.raises(ValueError, match="API_KEY"):
        Settings(llm_provider="anthropic")
    with pytest.raises(ValueError, match="BASE_URL"):
        Settings(llm_provider="openai_compatible", llm_model="m")


def test_a_remote_model_only_over_https():
    with pytest.raises(ValueError, match="https"):
        llm.OpenAICompatibleModel("http://api.example.com/v1", "m", "clave")


def test_redirects_are_not_followed():
    """La clave no viaja a otra dirección por una redirección (revisión OF-1705)."""
    handler = llm._NoRedirects()
    assert handler.redirect_request() is None
    assert any(isinstance(h, llm._NoRedirects) for h in llm._OPENER.handlers)
