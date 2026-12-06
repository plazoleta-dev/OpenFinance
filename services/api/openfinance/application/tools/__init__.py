"""Tool Gateway: herramientas tipadas sobre los casos de uso (ADR-0004, ADR-0027)."""

from openfinance.application.tools.catalog import READ_TOOLS, read_tools
from openfinance.application.tools.gateway import (
    UNTRUSTED_KEY,
    Registry,
    ToolResult,
    ToolSpec,
    call_tool,
)

__all__ = [
    "READ_TOOLS",
    "UNTRUSTED_KEY",
    "Registry",
    "ToolResult",
    "ToolSpec",
    "call_tool",
    "read_tools",
]
