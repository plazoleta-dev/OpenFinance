"""Adaptadores de modelos de lenguaje para el asistente (ADR-0027, OF-1704).

Sin SDK, con ``urllib`` como el adaptador del banco (ADR-0024):

- ``anthropic``: la Messages API de Anthropic. Por defecto ``claude-opus-5-5``.
- ``openai_compatible``: cualquier servidor con ``/chat/completions`` (Ollama, llama.cpp,
  vLLM…), normalmente en la misma red: con un modelo local no sale nada de casa.

Las pruebas usan un modelo simulado; estos adaptadores se prueban con ``_urlopen`` sustituido.
"""

from __future__ import annotations

import ipaddress
import json
import logging
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Sequence
from typing import Any

from openfinance.application.assistant import LanguageModel, ModelError, ModelReply, ModelTool
from openfinance.domain.assistant import Message, Role, ToolRequest
from openfinance.infrastructure.config import Settings

log = logging.getLogger(__name__)

TIMEOUT_SECONDS = 120
ANTHROPIC_URL = "https://api.anthropic.com/v1/messages"
ANTHROPIC_VERSION = "2026-10-21"
ANTHROPIC_DEFAULT_MODEL = "claude-opus-5-5"
FALLBACK_BETA = "server-side-fallback-2026-07-01"
FALLBACK_MODELS = frozenset(
    {
        "claude-opus-5-5",
        "claude-opus-5",
        "claude-fable-5-2",
        "claude-fable-5-1",
        "claude-sonnet-5-5",
    }
)
"""Modelos que admiten ``fallbacks: "default"``: si el modelo rechaza una petición por sus
clasificadores de seguridad, Anthropic la repite en otro modelo dentro de la misma llamada."""


class _NoRedirects(urllib.request.HTTPRedirectHandler):
    """Una redirección llevaría la clave del proveedor a otra dirección: no se sigue."""

    def redirect_request(self, *args: Any, **kwargs: Any) -> None:
        return None


_OPENER = urllib.request.build_opener(_NoRedirects)


def _urlopen(request: urllib.request.Request, timeout: float) -> Any:
    return _OPENER.open(request, timeout=timeout)


def _post(url: str, headers: dict[str, str], body: dict[str, Any], who: str) -> Any:
    request = urllib.request.Request(  # noqa: S310 - URL de la configuración, http(s)
        url,
        data=json.dumps(body).encode(),
        method="POST",
        headers={"Content-Type": "application/json", "Accept": "application/json", **headers},
    )
    try:
        with _urlopen(request, TIMEOUT_SECONDS) as response:
            raw = response.read()
    except urllib.error.HTTPError as exc:
        log.warning("%s respondió %s", who, exc.code)
        if exc.code in (401, 403):
            raise ModelError("la clave del proveedor no es válida") from None
        if exc.code == 429:
            raise ModelError("el proveedor está saturado; prueba en un momento") from None
        raise ModelError(f"el proveedor respondió con un error ({exc.code})") from None
    except (urllib.error.URLError, TimeoutError, OSError):
        log.warning("No se pudo contactar con %s", who)
        raise ModelError("no se ha podido contactar con el modelo") from None
    try:
        return json.loads(raw)
    except ValueError:
        raise ModelError("respuesta no válida del modelo") from None


def _check_url(url: str) -> str:
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValueError("OPENFINANCE_LLM_BASE_URL tiene que ser una URL http(s)")
    return url.rstrip("/")


class AnthropicModel:
    provider = "anthropic"
    sends_data_out = True

    def __init__(self, api_key: str, model: str = "", url: str = ANTHROPIC_URL) -> None:
        if not api_key:
            raise ValueError("Falta OPENFINANCE_LLM_API_KEY para el proveedor anthropic")
        self._key = api_key
        self.model = model or ANTHROPIC_DEFAULT_MODEL
        self._url = url

    def _messages(self, messages: Sequence[Message]) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        for m in messages:
            if m.role is Role.USER:
                out.append({"role": "user", "content": m.text})
            elif m.role is Role.ASSISTANT:
                if m.raw:
                    # Los bloques tal cual (razonamiento incluido): no se tocan al reenviarlos.
                    content: list[dict[str, Any]] = list(m.raw)
                else:
                    content = [{"type": "text", "text": m.text}] if m.text else []
                    content += [
                        {"type": "tool_use", "id": c.id, "name": c.name, "input": c.arguments}
                        for c in m.calls
                    ]
                out.append(
                    {"role": "assistant", "content": content or [{"type": "text", "text": "…"}]}
                )
            else:
                out.append(
                    {
                        "role": "user",
                        "content": [
                            {
                                "type": "tool_result",
                                "tool_use_id": r.call_id,
                                "content": r.content,
                                "is_error": r.is_error,
                            }
                            for r in m.results
                        ],
                    }
                )
        return out

    def complete(
        self,
        system: str,
        messages: Sequence[Message],
        tools: Sequence[ModelTool],
        max_tokens: int,
    ) -> ModelReply:
        body: dict[str, Any] = {
            "model": self.model,
            "max_tokens": max_tokens,
            "system": system,
            "messages": self._messages(messages),
            "tools": [
                {"name": t.name, "description": t.description, "input_schema": t.input_schema}
                for t in tools
            ],
        }
        headers = {"x-api-key": self._key, "anthropic-version": ANTHROPIC_VERSION}
        if self.model in FALLBACK_MODELS:
            body["fallbacks"] = "default"
            headers["anthropic-beta"] = FALLBACK_BETA
        data = _post(self._url, headers, body, "Anthropic")
        if not isinstance(data, dict) or not isinstance(data.get("content"), list):
            raise ModelError("respuesta no válida del modelo")
        usage = data.get("usage") or {}
        tokens_in = (
            int(usage.get("input_tokens", 0))
            + int(usage.get("cache_read_input_tokens", 0) or 0)
            + int(usage.get("cache_creation_input_tokens", 0) or 0)
        )
        tokens_out = int(usage.get("output_tokens", 0))
        if data.get("stop_reason") == "refusal":
            return ModelReply("", (), (), tokens_in, tokens_out, refused=True)
        blocks: list[dict[str, Any]] = data["content"]
        text = "\n\n".join(b.get("text", "") for b in blocks if b.get("type") == "text").strip()
        calls = tuple(
            ToolRequest(str(b["id"]), str(b["name"]), dict(b.get("input") or {}))
            for b in blocks
            if b.get("type") == "tool_use"
        )
        return ModelReply(text, calls, tuple(blocks), tokens_in, tokens_out)


class OpenAICompatibleModel:
    provider = "openai_compatible"

    def __init__(self, base_url: str, model: str, api_key: str = "") -> None:
        if not model:
            raise ValueError("Falta OPENFINANCE_LLM_MODEL para el proveedor openai_compatible")
        self._url = _check_url(base_url) + "/chat/completions"
        self.model = model
        self._key = api_key
        parsed = urllib.parse.urlparse(base_url)
        self.sends_data_out = not _local(parsed.hostname or "")
        if self.sends_data_out and parsed.scheme != "https":
            raise ValueError(
                "OPENFINANCE_LLM_BASE_URL: un modelo fuera de casa solo por https, "
                "para que ni la clave ni los datos viajen en claro"
            )

    def _messages(self, system: str, messages: Sequence[Message]) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = [{"role": "system", "content": system}]
        for m in messages:
            if m.role is Role.USER:
                out.append({"role": "user", "content": m.text})
            elif m.role is Role.ASSISTANT:
                item: dict[str, Any] = {"role": "assistant", "content": m.text or None}
                if m.calls:
                    item["tool_calls"] = [
                        {
                            "id": c.id,
                            "type": "function",
                            "function": {
                                "name": c.name,
                                "arguments": json.dumps(c.arguments, ensure_ascii=False),
                            },
                        }
                        for c in m.calls
                    ]
                out.append(item)
            else:
                out += [
                    {"role": "tool", "tool_call_id": r.call_id, "content": r.content}
                    for r in m.results
                ]
        return out

    def complete(
        self,
        system: str,
        messages: Sequence[Message],
        tools: Sequence[ModelTool],
        max_tokens: int,
    ) -> ModelReply:
        body = {
            "model": self.model,
            "max_tokens": max_tokens,
            "messages": self._messages(system, messages),
            "tools": [
                {
                    "type": "function",
                    "function": {
                        "name": t.name,
                        "description": t.description,
                        "parameters": t.input_schema,
                    },
                }
                for t in tools
            ],
        }
        headers = {"Authorization": f"Bearer {self._key}"} if self._key else {}
        data = _post(self._url, headers, body, "el modelo")
        try:
            message = data["choices"][0]["message"]
        except (KeyError, IndexError, TypeError):
            raise ModelError("respuesta no válida del modelo") from None
        calls = []
        for c in message.get("tool_calls") or []:
            function = c.get("function") or {}
            try:
                arguments = json.loads(function.get("arguments") or "{}")
            except ValueError:
                arguments = {}
            calls.append(
                ToolRequest(
                    str(c.get("id")),
                    str(function.get("name")),
                    arguments if isinstance(arguments, dict) else {},
                )
            )
        usage = data.get("usage") or {}
        return ModelReply(
            (message.get("content") or "").strip(),
            tuple(calls),
            (),
            int(usage.get("prompt_tokens", 0)),
            int(usage.get("completion_tokens", 0)),
        )


def _local(host: str) -> bool:
    """Si el servidor del modelo está en esta máquina o en la red de casa.

    Una dirección IP decide por sí misma (también las IPv6, que no llevan puntos); un nombre sin
    puntos es un servicio de Docker Compose o de la red local.
    """
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        address = None
    if address is not None:
        return address.is_private or address.is_loopback
    if host in ("localhost", "host.docker.internal") or "." not in host:
        return True
    return host.endswith((".local", ".lan", ".home.arpa", ".internal"))


def language_model(settings: Settings) -> LanguageModel | None:
    """El modelo configurado, o ``None`` si el asistente está apagado."""
    if settings.llm_provider == "anthropic":
        return AnthropicModel(settings.llm_api_key, settings.llm_model)
    if settings.llm_provider == "openai_compatible":
        return OpenAICompatibleModel(
            settings.llm_base_url, settings.llm_model, settings.llm_api_key
        )
    return None
