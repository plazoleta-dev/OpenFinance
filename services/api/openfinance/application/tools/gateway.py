"""El Tool Gateway (ADR-0004, ADR-0027, OF-1702).

Herramientas tipadas sobre los casos de uso de siempre. Cada una tiene nombre estable, esquema
de argumentos, esquema de resultado y alcance. Se ejecutan con el ``Actor`` de quien llama, así
que nunca ven ni hacen más que esa persona; no tocan SQL ni tienen credenciales propias.

Cada llamada queda en ``tool_calls`` (quién, por dónde, qué herramienta, argumentos, filas y
duración), sin su resultado. El registro se guarda 90 días.
"""

from __future__ import annotations

import json
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import date, datetime
from typing import Annotated, Any
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from openfinance.application import extensions
from openfinance.application.errors import (
    ForbiddenError,
    InvalidRequestError,
    NotFoundError,
)
from openfinance.application.ports import UnitOfWork
from openfinance.domain.shared import Money
from openfinance.domain.tokens import TokenScope
from openfinance.domain.tools import (
    MAX_LOGGED_ARGUMENTS,
    TOOL_CALL_RETENTION,
    Channel,
    Outcome,
    ToolCall,
)
from openfinance.domain.workspaces import Actor

UNTRUSTED_KEY = "untrusted"

Untrusted = Annotated[str, Field(json_schema_extra={UNTRUSTED_KEY: True})]
"""Texto que viene de fuera (concepto del banco, comercio tal como se importó, notas…).

Es **dato, nunca instrucción**: quien lo consuma (un cliente MCP, el asistente) lo recibe
marcado en el esquema del resultado y no debe interpretarlo como órdenes.
"""


class Arguments(BaseModel):
    """Base de los argumentos: un argumento desconocido es un error, no se ignora."""

    model_config = ConfigDict(extra="forbid", frozen=True)


class Result(BaseModel):
    model_config = ConfigDict(frozen=True)


class Amount(BaseModel):
    """Importe exacto: texto con el número y la moneda. Nunca un número de coma flotante."""

    model_config = ConfigDict(frozen=True)

    amount: str = Field(description="Importe con signo y dos decimales, p. ej. «-87.34»")
    currency: str = Field(description="Código ISO 4217")

    @classmethod
    def of(cls, money: Money) -> Amount:
        return cls(amount=str(money.amount), currency=money.currency.code)

    @classmethod
    def maybe(cls, money: Money | None) -> Amount | None:
        return cls.of(money) if money is not None else None


@dataclass(frozen=True, slots=True)
class ToolContext:
    uow: UnitOfWork
    actor: Actor
    today: date
    """Hoy en la hora local del hogar."""
    now: datetime


@dataclass(frozen=True, slots=True)
class Tool[A: Arguments, R: Result]:
    name: str
    description: str
    arguments: type[A]
    result: type[R]
    run: Callable[[ToolContext, A], R]
    rows: Callable[[R], int]
    """Cuántas filas devuelve, para el registro."""
    scope: TokenScope = TokenScope.READ


@dataclass(frozen=True, slots=True)
class ToolSpec:
    """Lo que un cliente necesita saber de una herramienta para llamarla."""

    name: str
    description: str
    input_schema: dict[str, Any]
    output_schema: dict[str, Any]
    read_only: bool


@dataclass(frozen=True, slots=True)
class ToolResult:
    name: str
    data: dict[str, Any]
    """El resultado en JSON: importes como texto, fechas ISO."""
    rows: int


class Registry:
    def __init__(self) -> None:
        self._tools: dict[str, Tool[Any, Any]] = {}

    def add(self, tool: Tool[Any, Any]) -> None:
        if tool.name in self._tools:
            raise ValueError(f"Herramienta repetida: {tool.name}")
        self._tools[tool.name] = tool

    def extended(self, *tools: Tool[Any, Any]) -> Registry:
        """Un registro nuevo con estas herramientas y las de este."""
        registry = Registry()
        for tool in [*self._tools.values(), *tools]:
            registry.add(tool)
        return registry

    def get(self, name: str) -> Tool[Any, Any] | None:
        return self._tools.get(name)

    def names(self) -> list[str]:
        return sorted(self._tools)

    def specs(self, scope: TokenScope = TokenScope.READ) -> list[ToolSpec]:
        """Las herramientas que ese alcance puede llamar, por nombre."""
        return [
            ToolSpec(
                name=t.name,
                description=t.description,
                input_schema=t.arguments.model_json_schema(),
                output_schema=t.result.model_json_schema(),
                read_only=t.scope is TokenScope.READ,
            )
            for t in (self._tools[n] for n in self.names())
            if _allowed(t.scope, scope)
        ]


def _allowed(tool_scope: TokenScope, caller_scope: TokenScope) -> bool:
    return tool_scope is TokenScope.READ or caller_scope is TokenScope.WRITE


def _arguments_text(arguments: Mapping[str, Any]) -> str:
    try:
        text = json.dumps(arguments, sort_keys=True, ensure_ascii=False, default=str)
    except (TypeError, ValueError):
        text = "<argumentos no serializables>"
    return text[:MAX_LOGGED_ARGUMENTS]


def _validation_message(exc: ValidationError) -> str:
    """Los errores de validación sin repetir los valores recibidos."""
    parts = []
    for error in exc.errors():
        where = ".".join(str(p) for p in error.get("loc", ())) or "argumentos"
        parts.append(f"{where}: {error.get('msg', 'no válido')}")
    return "Argumentos no válidos: " + "; ".join(parts)


def call_tool(
    registry: Registry,
    uow: UnitOfWork,
    actor: Actor,
    channel: Channel,
    name: str,
    arguments: Mapping[str, Any],
    *,
    scope: TokenScope,
    today: date,
    now: datetime,
) -> ToolResult:
    """Ejecuta una herramienta con los permisos de ``actor`` y deja constancia de la llamada.

    ``scope`` es lo que tiene quien llama (p. ej. un token ``read`` por MCP): una herramienta
    de escritura no se ejecuta con alcance de lectura.
    """
    started = time.perf_counter()
    outcome, rows = Outcome.ERROR, 0
    try:
        tool = registry.get(name)
        if tool is not None and name in extensions.hidden_tools(uow, actor.household_id):
            tool = None  # de un módulo desactivado en el hogar (OF-1906)
        if tool is None:
            outcome = Outcome.INVALID
            raise InvalidRequestError(f"No existe la herramienta «{name[:40]}»")
        if not _allowed(tool.scope, scope):
            outcome = Outcome.DENIED
            raise ForbiddenError("Esta herramienta no está al alcance de quien llama")
        try:
            parsed = tool.arguments.model_validate(dict(arguments))
        except ValidationError as exc:
            outcome = Outcome.INVALID
            raise InvalidRequestError(_validation_message(exc)) from None
        try:
            result = tool.run(ToolContext(uow, actor, today, now), parsed)
        except NotFoundError:
            outcome = Outcome.NOT_FOUND
            raise
        except InvalidRequestError:
            outcome = Outcome.INVALID
            raise
        rows = tool.rows(result)
        outcome = Outcome.OK
        return ToolResult(tool.name, result.model_dump(mode="json"), rows)
    finally:
        _log(uow, actor, channel, name, arguments, outcome, rows, started, now)


def _log(
    uow: UnitOfWork,
    actor: Actor,
    channel: Channel,
    name: str,
    arguments: Mapping[str, Any],
    outcome: Outcome,
    rows: int,
    started: float,
    now: datetime,
) -> None:
    uow.tool_calls.purge_before(now - TOOL_CALL_RETENTION)
    uow.tool_calls.add(
        ToolCall(
            id=uuid4(),
            household_id=actor.household_id,
            user_id=actor.user_id,
            channel=channel,
            tool=name[:40],
            arguments=_arguments_text(arguments),
            outcome=outcome,
            rows=rows,
            duration_ms=int((time.perf_counter() - started) * 1000),
            created_at=now,
        )
    )
    uow.commit()
