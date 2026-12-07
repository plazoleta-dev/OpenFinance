"""Módulos oficiales (ADR-0006, ADR-0028).

Cada módulo es un paquete ``openfinance.modules.<id>`` con su manifiesto, y solo importa
``openfinance.modules.sdk`` y ``openfinance.domain`` (lo comprueba ``import-linter``). El Core no
importa ningún módulo: ``openfinance.main`` los carga desde ``registry`` al arrancar.
"""
