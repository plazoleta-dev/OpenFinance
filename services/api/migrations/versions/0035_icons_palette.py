"""iconos de Material Symbols y paleta cerrada en categorías, objetivos y eventos (OF-1803)

Los emoji pasan a nombres de Material Symbols Rounded del catálogo de
``openfinance.domain.shared.appearance`` y los colores ``#rrggbb`` de las categorías a claves de
la paleta. Las categorías de serie se reconocen por su ``slug``; el resto, por su emoji y por el
tono más cercano de la paleta. Un emoji desconocido queda en el icono genérico de cada cosa.

Bajar convierte de vuelta: las categorías de serie recuperan su emoji y color de siempre; lo demás,
el emoji equivalente o uno genérico.

Revision ID: 0035_icons_palette
Revises: 0034_assistant
Create Date: 2026-12-06
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0035_icons_palette"
down_revision: str | None = "0034_assistant"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Copias congeladas: el resultado no debe cambiar si cambian el dominio o el catálogo.
_DEFAULTS = {
    # slug: (emoji, color antiguo, icono, clave de la paleta)
    "vivienda": ("🏠", "#0f766e", "home", "teal"),
    "super": ("🛒", "#16a34a", "shopping_cart", "mint"),
    "suministros": ("💡", "#ca8a04", "bolt", "yellow"),
    "restaurantes": ("🍽️", "#ea580c", "restaurant", "amber"),
    "transporte": ("🚗", "#2563eb", "directions_car", "blue"),
    "suscripciones": ("📺", "#7c3aed", "subscriptions", "slate"),
    "salud": ("💪", "#db2777", "fitness_center", "violet"),
    "ocio": ("🎟️", "#0891b2", "local_activity", "pink"),
    "ropa": ("👕", "#9333ea", "checkroom", "purple"),
    "hogar": ("🛋️", "#65a30d", "chair", "orange"),
    "viajes": ("✈️", "#0284c7", "flight", "sky"),
    "regalos": ("🎁", "#e11d48", "redeem", "red"),
    "otros": ("📦", "#64748b", "category", "gray"),
}

_EMOJI = {
    "🏠": "home", "🏡": "home", "🛒": "shopping_cart", "💡": "bolt", "⚡": "bolt",
    "🍽": "restaurant", "🍕": "restaurant", "🍔": "restaurant", "🚗": "directions_car",
    "🚙": "directions_car", "📺": "subscriptions", "💪": "fitness_center", "🏋": "fitness_center",
    "🎟": "local_activity", "🎬": "local_activity", "👕": "checkroom", "👗": "checkroom",
    "🛋": "chair", "✈": "flight", "🎁": "redeem", "📦": "category", "🏷": "sell",
    "🐶": "pets", "🐱": "pets", "🐾": "pets", "🎓": "school", "📚": "menu_book", "📖": "menu_book",
    "👶": "child_care", "🍼": "child_care", "🏥": "medical_services", "🩺": "medical_services",
    "💊": "local_pharmacy", "☕": "local_cafe", "🍺": "local_bar", "🍷": "local_bar",
    "⛽": "local_gas_station", "🚆": "train", "🚇": "train", "🚕": "local_taxi",
    "🅿": "local_parking", "🎮": "sports_esports", "🎵": "music_note", "🎶": "music_note",
    "📱": "mobile", "📶": "wifi", "💧": "water_drop", "💆": "spa", "💇": "content_cut",
    "✂": "content_cut", "🤝": "volunteer_activism", "🎉": "celebration", "🎂": "celebration",
    "🎄": "celebration", "💼": "work", "💻": "computer", "🔧": "build", "🛠": "build",
    "❤": "favorite", "🧾": "receipt_long", "🏦": "account_balance", "💶": "payments",
    "💰": "savings", "🐷": "savings", "🎯": "savings", "🛟": "shield", "🛡": "shield",
    "🏖": "beach_access", "🌴": "beach_access", "🧳": "luggage", "⛰": "hiking", "🥾": "hiking",
    "🏔": "hiking",
}  # fmt: skip

_BACK = {
    "home": "🏠", "shopping_cart": "🛒", "bolt": "💡", "restaurant": "🍽️",
    "directions_car": "🚗", "subscriptions": "📺", "fitness_center": "💪",
    "local_activity": "🎟️", "checkroom": "👕", "chair": "🛋️", "flight": "✈️", "redeem": "🎁",
    "category": "📦", "sell": "🏷️", "pets": "🐶", "school": "🎓", "menu_book": "📚",
    "child_care": "👶", "medical_services": "🏥", "local_pharmacy": "💊", "local_cafe": "☕",
    "local_bar": "🍺", "local_gas_station": "⛽", "train": "🚆", "local_taxi": "🚕",
    "local_parking": "🅿️", "sports_esports": "🎮", "music_note": "🎵", "mobile": "📱",
    "wifi": "📶", "water_drop": "💧", "spa": "💆", "content_cut": "💇",
    "volunteer_activism": "🤝", "celebration": "🎉", "work": "💼", "computer": "💻",
    "build": "🔧", "favorite": "❤️", "receipt_long": "🧾", "account_balance": "🏦",
    "payments": "💶", "savings": "🎯", "shield": "🛟", "beach_access": "🏖️", "luggage": "🧳",
    "hiking": "🥾", "trending_up": "📈", "price_change": "📈",
}  # fmt: skip

# Tono de gráfico de cada clave, para elegir la más cercana a un color propio.
_PALETTE = {
    "teal": "#115e59", "mint": "#2db3a0", "amber": "#f2a541", "blue": "#5b7be0",
    "yellow": "#eab308", "orange": "#e5793b", "violet": "#a78bfa", "slate": "#64748b",
    "gray": "#cbd5e1", "sky": "#38bdf8", "pink": "#ec4899", "purple": "#c084fc",
    "red": "#f04438", "green": "#12b76a",
}  # fmt: skip
_OLD_COLORS = {old: key for _e, old, _i, key in _DEFAULTS.values() if old != "#64748b"}
_PALETTE_BACK = {key: old for _e, old, _i, key in _DEFAULTS.values()} | {
    "green": "#16a34a",
    "gray": "#64748b",
}

_categories = sa.table(
    "categories",
    sa.column("id", sa.Uuid()),
    sa.column("slug", sa.String()),
    sa.column("icon", sa.String()),
    sa.column("color", sa.String()),
)
_goals = sa.table("goals", sa.column("id", sa.Uuid()), sa.column("icon", sa.String()))
_events = sa.table("events", sa.column("id", sa.Uuid()), sa.column("icon", sa.String()))


def _icon(emoji: str, fallback: str) -> str:
    key = emoji.replace("️", "").strip()
    return _EMOJI.get(key) or _EMOJI.get(key[:1]) or fallback


def _rgb(color: str) -> tuple[int, int, int]:
    h = color.lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def _palette(color: str) -> str:
    color = color.lower()
    if color in _OLD_COLORS:
        return _OLD_COLORS[color]
    if color == "#64748b":
        return "slate"
    try:
        r, g, b = _rgb(color)
    except ValueError:
        return "slate"
    return min(
        _PALETTE,
        key=lambda k: sum((x - y) ** 2 for x, y in zip((r, g, b), _rgb(_PALETTE[k]), strict=True)),
    )


def _resize(table: str, column: str, before: int, after: int) -> None:
    with op.batch_alter_table(table) as batch:
        batch.alter_column(
            column,
            existing_type=sa.String(length=before),
            type_=sa.String(length=after),
            existing_nullable=False,
        )


def upgrade() -> None:
    _resize("categories", "icon", 16, 32)
    _resize("categories", "color", 7, 16)
    _resize("goals", "icon", 16, 32)
    _resize("events", "icon", 8, 32)
    bind = op.get_bind()
    for row in bind.execute(sa.select(_categories)).all():
        default = _DEFAULTS.get(row.slug or "")
        icon = default[2] if default else _icon(row.icon, "sell")
        color = default[3] if default else _palette(row.color)
        bind.execute(
            _categories.update().where(_categories.c.id == row.id).values(icon=icon, color=color)
        )
    for table, fallback in ((_goals, "savings"), (_events, "luggage")):
        for row in bind.execute(sa.select(table)).all():
            bind.execute(
                table.update().where(table.c.id == row.id).values(icon=_icon(row.icon, fallback))
            )


def downgrade() -> None:
    bind = op.get_bind()
    for row in bind.execute(sa.select(_categories)).all():
        default = _DEFAULTS.get(row.slug or "")
        icon = default[0] if default else _BACK.get(row.icon, "🏷️")
        color = default[1] if default else _PALETTE_BACK.get(row.color, "#64748b")
        bind.execute(
            _categories.update().where(_categories.c.id == row.id).values(icon=icon, color=color)
        )
    for table, fallback in ((_goals, "🎯"), (_events, "🧳")):
        for row in bind.execute(sa.select(table)).all():
            bind.execute(
                table.update()
                .where(table.c.id == row.id)
                .values(icon=_BACK.get(row.icon, fallback))
            )
    _resize("events", "icon", 32, 8)
    _resize("goals", "icon", 32, 16)
    _resize("categories", "color", 16, 7)
    _resize("categories", "icon", 32, 16)
