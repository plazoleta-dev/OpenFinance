import logging
import time
from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager, contextmanager
from uuid import uuid4

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session, sessionmaker
from starlette.concurrency import run_in_threadpool

from openfinance import __version__
from openfinance.api import health, mcp, v1
from openfinance.api.deps import bearer_token, get_attachment_store
from openfinance.application import events, extensions
from openfinance.application.attachments import purge_deleted
from openfinance.application.errors import (
    AggregatorError,
    ApplicationError,
    AuthenticationError,
    ConflictError,
    ForbiddenError,
    InvalidRequestError,
    NotFoundError,
)
from openfinance.application.imports import purge_expired_imports
from openfinance.domain.imports.batch import MAX_FILE_BYTES
from openfinance.infrastructure.config import Settings, get_settings
from openfinance.infrastructure.db.repositories import SqlUnitOfWork
from openfinance.infrastructure.db.session import get_session_factory
from openfinance.infrastructure.logs import (
    REQUEST_ID_HEADER,
    configure_logging,
    request_id_var,
    sanitize_request_id,
)
from openfinance.infrastructure.time import utc_now
from openfinance.modules import registry as module_registry

logger = logging.getLogger(__name__)

CSRF_HEADER = "X-Requested-With"
CSRF_VALUE = "OpenFinance"
_SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})

_STATUS = {
    AuthenticationError: status.HTTP_401_UNAUTHORIZED,
    ForbiddenError: status.HTTP_403_FORBIDDEN,
    NotFoundError: status.HTTP_404_NOT_FOUND,
    ConflictError: status.HTTP_409_CONFLICT,
    InvalidRequestError: status.HTTP_422_UNPROCESSABLE_CONTENT,
    AggregatorError: status.HTTP_502_BAD_GATEWAY,
}


async def _application_error(_: Request, exc: Exception) -> JSONResponse:
    code = next((c for t, c in _STATUS.items() if isinstance(exc, t)), 400)
    body = {"detail": str(exc)}
    if isinstance(reason := getattr(exc, "code", None), str):
        body["code"] = reason  # para que la web distinga, p. ej., un módulo desactivado
    return JSONResponse(body, status_code=code)


_MAX_BODY_BYTES = MAX_FILE_BYTES + 64 * 1024


async def _limit_body_size(request: Request, call_next):  # type: ignore[no-untyped-def]
    """Rechaza cuerpos grandes antes de recibirlos (el proxy también lo limita)."""
    length = request.headers.get("content-length")
    if length is not None and (not length.isdigit() or int(length) > _MAX_BODY_BYTES):
        return JSONResponse(
            {"detail": "El archivo es demasiado grande (máximo 5 MB)"},
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
        )
    return await call_next(request)


def _csrf_guard(session_cookie_name: str):  # type: ignore[no-untyped-def]
    async def _require_csrf_header(request: Request, call_next):  # type: ignore[no-untyped-def]
        """Las escrituras con sesión exigen una cabecera propia.

        Un formulario de otra web no puede enviarla, y desde JavaScript obliga a una petición
        previa de CORS que solo aceptan los orígenes configurados. Las peticiones con token
        (``Authorization: Bearer``) no la necesitan: el navegador nunca añade ese token por su
        cuenta, así que no hay CSRF posible (ADR-0027). Una petición con cookie **y** token se
        rechaza, para que nunca sea ambiguo quién actúa.
        """
        if request.url.path.startswith("/api/"):
            has_token = bearer_token(request) is not None
            if has_token and session_cookie_name in request.cookies:
                return JSONResponse(
                    {"detail": "Usa la sesión o un token, no los dos a la vez"},
                    status_code=status.HTTP_400_BAD_REQUEST,
                )
            # Entrar, salir y aceptar invitaciones son cosa del navegador: siempre la piden.
            exempt = has_token and not request.url.path.startswith("/api/v1/auth/")
            if (
                not exempt
                and request.method not in _SAFE_METHODS
                and request.headers.get(CSRF_HEADER) != CSRF_VALUE
            ):
                return JSONResponse(
                    {"detail": f"Falta la cabecera {CSRF_HEADER}: {CSRF_VALUE}"},
                    status_code=status.HTTP_403_FORBIDDEN,
                )
        return await call_next(request)

    return _require_csrf_header


def _open_uow(factory: sessionmaker[Session]):  # type: ignore[no-untyped-def]
    @contextmanager
    def open_uow() -> Iterator[SqlUnitOfWork]:
        with factory() as session:
            yield SqlUnitOfWork(session)

    return open_uow


async def _dispatch_events(request: Request, call_next):  # type: ignore[no-untyped-def]
    """Tras una escritura, reparte a los módulos los eventos que dejó (ADR-0028, OF-1903).

    La respuesta ya está decidida: un módulo que falla no la cambia, solo deja su entrega
    para reintentarla en la siguiente escritura o con ``openfinance events``.
    """
    response = await call_next(request)
    if request.method in _SAFE_METHODS or not extensions.host().listens():
        return response
    factory = request.app.dependency_overrides.get(get_session_factory, get_session_factory)()
    try:
        await run_in_threadpool(events.dispatch, _open_uow(factory), utc_now())
    except Exception:  # repartir nunca rompe una respuesta
        logger.warning("No se han podido repartir los eventos", exc_info=True)
    return response


async def _request_context(request: Request, call_next):  # type: ignore[no-untyped-def]
    """Da a cada petición un identificador (el de nginx si es válido), lo devuelve en
    `X-Request-ID` y deja una línea de acceso sin query ni cabeceras (OF-904)."""
    request_id = sanitize_request_id(request.headers.get(REQUEST_ID_HEADER)) or uuid4().hex
    token = request_id_var.set(request_id)
    started = time.perf_counter()
    try:
        try:
            response = await call_next(request)
        except Exception:
            logger.exception("%s %s -> error no controlado", request.method, request.url.path)
            raise
        elapsed_ms = (time.perf_counter() - started) * 1000
        # /health y /ready los consulta el orquestador cada pocos segundos: a nivel DEBUG.
        quiet = request.url.path in ("/health", "/ready")
        logger.log(
            logging.DEBUG if quiet else logging.INFO,
            "%s %s -> %d en %.0f ms",
            request.method,
            request.url.path,
            response.status_code,
            elapsed_ms,
        )
        response.headers[REQUEST_ID_HEADER] = request_id
        return response
    finally:
        request_id_var.reset(token)


async def _validation_error(_: Request, exc: Exception) -> JSONResponse:
    """Como el de FastAPI, pero sin devolver los valores enviados (p. ej. contraseñas)."""
    errors = exc.errors() if isinstance(exc, RequestValidationError) else []
    detail = [{k: v for k, v in e.items() if k in ("type", "loc", "msg")} for e in errors]
    return JSONResponse({"detail": detail}, status_code=status.HTTP_422_UNPROCESSABLE_CONTENT)


@asynccontextmanager
async def _lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Al arrancar, borra el archivo de las vistas previas caducadas (OF-607).

    Si la base de datos aún no responde, la API arranca igual: la purga se repite en cada
    vista previa y en cada inicio de sesión.
    """
    factory = app.dependency_overrides.get(get_session_factory, get_session_factory)()
    try:
        with factory() as session:
            purged = purge_expired_imports(SqlUnitOfWork(session), utc_now())
        if purged:
            logger.info("Vistas previas caducadas purgadas al arrancar: %d", purged)
        with factory() as session:
            old = purge_deleted(SqlUnitOfWork(session), get_attachment_store(), utc_now())
        if old:
            logger.info("Adjuntos borrados hace más de 30 días purgados: %d", old)
    except Exception:  # nunca impide arrancar
        logger.warning("No se han podido purgar las vistas previas al arrancar", exc_info=True)
    yield


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    configure_logging(settings.log_level)
    # Un módulo mal declarado o incompatible para el arranque aquí, con su motivo (OF-1901).
    # Los puntos de extensión del Core los responden los módulos (ADR-0028).
    modules = module_registry.install(__version__)
    app = FastAPI(
        title="OpenFinance API",
        version=__version__,
        license_info={"name": "AGPL-3.0-or-later", "identifier": "AGPL-3.0-or-later"},
        docs_url=None if settings.is_production else "/docs",
        redoc_url=None if settings.is_production else "/redoc",
        openapi_url=None if settings.is_production else "/openapi.json",
        lifespan=_lifespan,
    )
    # El último en añadirse es el más externo: CORS envuelve al resto para que también
    # las respuestas 403/413 lleven sus cabeceras.
    app.middleware("http")(_dispatch_events)
    app.middleware("http")(_csrf_guard(settings.session_cookie_name))
    app.middleware("http")(_limit_body_size)
    app.middleware("http")(_request_context)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Content-Type", CSRF_HEADER],
    )
    app.add_exception_handler(ApplicationError, _application_error)
    app.add_exception_handler(RequestValidationError, _validation_error)
    app.include_router(health.router)
    app.include_router(v1.router)
    app.include_router(mcp.router)
    app.state.modules = modules
    return app


app = create_app()
