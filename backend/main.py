from __future__ import annotations

import asyncio
import os
import re
import sqlite3
import time
from contextlib import asynccontextmanager
from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import httpx
from dotenv import load_dotenv
from email_validator import EmailNotValidError, validate_email
from fastapi import FastAPI, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer
from pydantic import BaseModel, Field
from pwdlib import PasswordHash
from starlette.concurrency import run_in_threadpool

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")

API_BASE_URL = os.getenv("EXCHANGE_API_BASE_URL", "https://open.er-api.com/v6/latest").rstrip("/")
HISTORY_API_BASE_URL = os.getenv("HISTORY_API_BASE_URL", "https://api.frankfurter.app").rstrip("/")
CACHE_TTL_SECONDS = max(0, int(os.getenv("RATE_CACHE_TTL_SECONDS", "3600")))
DATABASE_PATH = Path(os.getenv("DATABASE_PATH", str(ROOT / "data" / "accounts.sqlite3")))
SESSION_SECRET = os.getenv("APP_SECRET_KEY", "")
SESSION_COOKIE_SECURE = os.getenv("SESSION_COOKIE_SECURE", "false").lower() == "true"
SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 14
SESSION_COOKIE_NAME = "bluebird_session"
STATIC_DIR = ROOT / "static"
password_hash = PasswordHash.recommended()

_cache: dict[str, tuple[float, Any]] = {}
_cache_lock = asyncio.Lock()


@asynccontextmanager
async def lifespan(app: FastAPI):
    if not SESSION_SECRET:
        raise RuntimeError("APP_SECRET_KEY must be configured in the project .env file.")
    initialize_database()
    app.state.http = httpx.AsyncClient(timeout=12.0, follow_redirects=True)
    yield
    await app.state.http.aclose()


app = FastAPI(title="Bluebird Currency", version="1.0.0", lifespan=lifespan)
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.middleware("http")
async def protect_converter_document(request: Request, call_next):
    if request.url.path == "/static/index.html" and not get_session_user(request):
        with database_connection() as connection:
            has_accounts = connection.execute("SELECT 1 FROM users LIMIT 1").fetchone() is not None
        return RedirectResponse("/login" if has_accounts else "/register", status_code=303)
    return await call_next(request)


class RegisterPayload(BaseModel):
    username: str = Field(min_length=3, max_length=32)
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=10, max_length=128)


class LoginPayload(BaseModel):
    identifier: str = Field(min_length=1, max_length=254)
    password: str = Field(min_length=1, max_length=128)


@contextmanager
def database_connection():
    connection = sqlite3.connect(DATABASE_PATH, timeout=10)
    connection.row_factory = sqlite3.Row
    try:
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()


def initialize_database() -> None:
    DATABASE_PATH.parent.mkdir(parents=True, exist_ok=True)
    with database_connection() as connection:
        connection.execute("PRAGMA journal_mode=WAL")
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL,
                username_key TEXT NOT NULL UNIQUE,
                email TEXT NOT NULL,
                email_key TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )


def session_serializer() -> URLSafeTimedSerializer:
    return URLSafeTimedSerializer(SESSION_SECRET, salt="bluebird-account-session-v1")


def public_user(row: sqlite3.Row) -> dict[str, str]:
    return {"username": row["username"], "email": row["email"], "created_at": row["created_at"]}


def get_session_user(request: Request) -> dict[str, str] | None:
    token = request.cookies.get(SESSION_COOKIE_NAME)
    if not token:
        return None
    try:
        session = session_serializer().loads(token, max_age=SESSION_MAX_AGE_SECONDS)
        user_id = int(session["user_id"])
    except (BadSignature, SignatureExpired, KeyError, TypeError, ValueError):
        return None
    with database_connection() as connection:
        row = connection.execute(
            "SELECT username, email, created_at FROM users WHERE id = ?", (user_id,)
        ).fetchone()
    return public_user(row) if row else None


def set_session_cookie(response: Response, user_id: int) -> None:
    token = session_serializer().dumps({"user_id": user_id})
    response.set_cookie(
        SESSION_COOKIE_NAME,
        token,
        max_age=SESSION_MAX_AGE_SECONDS,
        httponly=True,
        secure=SESSION_COOKIE_SECURE,
        samesite="lax",
        path="/",
    )


def validate_email_address(value: str) -> str:
    try:
        return validate_email(value.strip(), check_deliverability=False).normalized
    except EmailNotValidError as exc:
        raise HTTPException(status_code=422, detail="Enter a valid email address.") from exc


def user_by_login_identifier(identifier: str) -> sqlite3.Row | None:
    normalized = identifier.strip().casefold()
    with database_connection() as connection:
        return connection.execute(
            """SELECT id, username, email, password_hash, created_at FROM users
               WHERE username_key = ? OR email_key = ?""",
            (normalized, normalized),
        ).fetchone()


async def _cached_json(
    path: str,
    params: dict[str, str] | None = None,
    ttl: int | None = None,
    base_url: str | None = None,
) -> Any:
    query = "&".join(f"{key}={value}" for key, value in sorted((params or {}).items()))
    provider_url = (base_url or API_BASE_URL).rstrip("/")
    cache_key = f"{provider_url}/{path.lstrip('/')}?{query}"
    now = time.monotonic()
    async with _cache_lock:
        cached = _cache.get(cache_key)
        if cached and cached[0] > now:
            return cached[1]

    try:
        response = await app.state.http.get(f"{provider_url}/{path.lstrip('/')}", params=params)
        response.raise_for_status()
        payload = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(status_code=502, detail="The exchange-rate provider is temporarily unavailable.") from exc
    if payload.get("result") == "error":
        raise HTTPException(status_code=502, detail="The exchange-rate provider returned an error.")

    cache_seconds = CACHE_TTL_SECONDS if ttl is None else ttl
    if cache_seconds:
        async with _cache_lock:
            _cache[cache_key] = (time.monotonic() + cache_seconds, payload)
    return payload


@app.get("/")
async def landing_page() -> FileResponse:
    return FileResponse(STATIC_DIR / "landing.html")


@app.get("/app")
async def converter_page(request: Request) -> Response:
    user = get_session_user(request)
    if user:
        return FileResponse(STATIC_DIR / "index.html")
    with database_connection() as connection:
        has_accounts = connection.execute("SELECT 1 FROM users LIMIT 1").fetchone() is not None
    return RedirectResponse("/login" if has_accounts else "/register", status_code=303)


@app.get("/register")
async def register_page() -> FileResponse:
    return FileResponse(STATIC_DIR / "register.html")


@app.get("/login")
async def login_page() -> FileResponse:
    return FileResponse(STATIC_DIR / "login.html")


@app.post("/api/auth/register", status_code=201)
async def register(payload: RegisterPayload) -> dict[str, str]:
    username = payload.username.strip()
    if not re.fullmatch(r"[\w.-]{3,32}", username, flags=re.UNICODE):
        raise HTTPException(
            status_code=422,
            detail="Use 3–32 letters, numbers, dots, underscores, or hyphens for your username.",
        )
    normalized_email = validate_email_address(payload.email)
    username_key = username.casefold()
    email_key = normalized_email.casefold()
    if user_by_login_identifier(username_key):
        raise HTTPException(status_code=409, detail="That username or email is already registered.")

    created_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
    hashed_password = await run_in_threadpool(password_hash.hash, payload.password)
    try:
        with database_connection() as connection:
            cursor = connection.execute(
                """INSERT INTO users (username, username_key, email, email_key, password_hash, created_at)
                   VALUES (?, ?, ?, ?, ?, ?)""",
                (username, username_key, normalized_email, email_key, hashed_password, created_at),
            )
    except sqlite3.IntegrityError as exc:
        raise HTTPException(status_code=409, detail="That username or email is already registered.") from exc
    return {"username": username, "email": normalized_email, "created_at": created_at}


@app.post("/api/auth/login")
async def login(payload: LoginPayload, response: Response) -> dict[str, dict[str, str]]:
    user = user_by_login_identifier(payload.identifier)
    password_matches = (
        await run_in_threadpool(password_hash.verify, payload.password, user["password_hash"])
        if user
        else False
    )
    if not user or not password_matches:
        raise HTTPException(status_code=401, detail="Those sign-in details don’t match. Check them and try again.")
    set_session_cookie(response, user["id"])
    return {"user": public_user(user)}


@app.get("/api/auth/me")
async def current_account(request: Request) -> dict[str, dict[str, str] | None]:
    return {"user": get_session_user(request)}


@app.post("/api/auth/logout")
async def logout(response: Response) -> dict[str, bool]:
    response.delete_cookie(SESSION_COOKIE_NAME, path="/", httponly=True, secure=SESSION_COOKIE_SECURE, samesite="lax")
    return {"ok": True}


@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "provider": "ExchangeRate-API"}


@app.get("/api/currencies")
async def currencies() -> dict[str, str]:
    quote = await _cached_json("USD", ttl=86_400)
    rates = quote.get("rates")
    if not isinstance(rates, dict) or not rates:
        raise HTTPException(status_code=502, detail="The exchange-rate provider returned no currencies.")
    return {code: code for code in rates if isinstance(code, str) and len(code) == 3 and code.isalpha()}


@app.get("/api/convert")
async def convert(
    amount: float = Query(gt=0, le=1_000_000_000_000),
    from_currency: str = Query(min_length=3, max_length=3),
    to_currency: str = Query(min_length=3, max_length=3),
) -> dict[str, Any]:
    source = from_currency.upper()
    target = to_currency.upper()
    available = await currencies()
    if source not in available or target not in available:
        raise HTTPException(status_code=422, detail="Choose supported three-letter currency codes.")

    if source == target:
        rate, rate_date = 1.0, date.today().isoformat()
    else:
        quote = await _cached_json(source, ttl=CACHE_TTL_SECONDS)
        rates = quote.get("rates", {})
        if target not in rates:
            raise HTTPException(status_code=502, detail="The exchange-rate provider has no quote for this pair.")
        rate = rates[target]
        updated_at = quote.get("time_last_update_unix")
        rate_date = (
            datetime.fromtimestamp(int(updated_at), timezone.utc).date().isoformat()
            if updated_at
            else date.today().isoformat()
        )

    return {
        "amount": amount,
        "from": source,
        "to": target,
        "rate": rate,
        "result": amount * rate,
        "date": rate_date,
    }


@app.get("/api/history")
async def history(
    from_currency: str = Query(min_length=3, max_length=3),
    to_currency: str = Query(min_length=3, max_length=3),
    days: int = Query(default=30, ge=7, le=365),
) -> dict[str, Any]:
    source, target = from_currency.upper(), to_currency.upper()
    available = await currencies()
    if source not in available or target not in available:
        raise HTTPException(status_code=422, detail="Choose supported three-letter currency codes.")
    if source == target:
        today = date.today()
        return {"from": source, "to": target, "rates": [{"date": (today - timedelta(days=offset)).isoformat(), "rate": 1.0} for offset in range(days, -1, -1)]}

    history_currencies = await _cached_json("currencies", ttl=86_400, base_url=HISTORY_API_BASE_URL)
    if source not in history_currencies or target not in history_currencies:
        return {"from": source, "to": target, "rates": []}

    end = date.today().isoformat()
    start = (date.today() - timedelta(days=days)).isoformat()
    payload = await _cached_json(
        f"{start}..{end}",
        {"from": source, "to": target},
        ttl=3_600,
        base_url=HISTORY_API_BASE_URL,
    )
    return {
        "from": source,
        "to": target,
        "rates": [{"date": day, "rate": values[target]} for day, values in sorted(payload.get("rates", {}).items())],
    }
