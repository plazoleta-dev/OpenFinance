"""Iconos y colores de lo que el hogar nombra: categorías, objetivos y eventos (OF-1803).

Los iconos son nombres de Material Symbols Rounded de un catálogo cerrado, los mismos que la web
lleva empaquetados (``apps/web/scripts/icons.mjs``); los colores, claves de una paleta cuyos tonos
define la web para el tema claro y el oscuro. Así no hay emoji en la interfaz ni colores sueltos
que no se puedan leer en los dos temas.
"""

from __future__ import annotations

from typing import Literal, cast, get_args

IconName = Literal[
    # Categorías de serie
    "home",
    "shopping_cart",
    "bolt",
    "restaurant",
    "directions_car",
    "subscriptions",
    "fitness_center",
    "local_activity",
    "checkroom",
    "chair",
    "flight",
    "redeem",
    "category",
    # Para categorías propias
    "sell",
    "pets",
    "school",
    "child_care",
    "medical_services",
    "local_pharmacy",
    "local_cafe",
    "local_bar",
    "local_gas_station",
    "train",
    "local_taxi",
    "local_parking",
    "sports_esports",
    "music_note",
    "menu_book",
    "mobile",
    "wifi",
    "water_drop",
    "spa",
    "content_cut",
    "volunteer_activism",
    "celebration",
    "work",
    "computer",
    "build",
    "favorite",
    "receipt_long",
    "account_balance",
    "payments",
    # Objetivos, eventos e ideas
    "savings",
    "shield",
    "beach_access",
    "luggage",
    "hiking",
    "trending_up",
    "price_change",
]
"""Iconos que se pueden guardar o que calcula el Core (ideas)."""

PaletteKey = Literal[
    "teal",
    "mint",
    "amber",
    "blue",
    "yellow",
    "orange",
    "violet",
    "slate",
    "gray",
    "sky",
    "pink",
    "purple",
    "red",
    "green",
]
"""Colores de categoría: cada clave tiene fondo de ficha, color de icono y color de gráfico."""

ICON_NAMES: frozenset[str] = frozenset(get_args(IconName))
PALETTE: frozenset[str] = frozenset(get_args(PaletteKey))

DEFAULT_CATEGORY_ICON: IconName = "sell"
DEFAULT_CATEGORY_COLOR: PaletteKey = "slate"
DEFAULT_GOAL_ICON: IconName = "savings"
DEFAULT_EVENT_ICON: IconName = "luggage"


def is_icon(value: str) -> bool:
    return value in ICON_NAMES


def is_palette(value: str) -> bool:
    return value in PALETTE


def as_icon(value: str) -> IconName:
    """Un nombre leído de fuera (base de datos) como icono del catálogo."""
    if not is_icon(value):
        raise ValueError(f"Icono fuera del catálogo: {value!r}")
    return cast(IconName, value)


def as_palette(value: str) -> PaletteKey:
    """Una clave leída de fuera (base de datos) como color de la paleta."""
    if not is_palette(value):
        raise ValueError(f"Color fuera de la paleta: {value!r}")
    return cast(PaletteKey, value)
