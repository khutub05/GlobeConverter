from __future__ import annotations

import asyncio
import os
import time
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")

API_BASE_URL = os.getenv("EXCHANGE_API_BASE_URL", "https://open.er-api.com/v6/latest").rstrip("/")
HISTORY_API_BASE_URL = os.getenv("HISTORY_API_BASE_URL", "https://api.frankfurter.app").rstrip("/")
CACHE_TTL_SECONDS = max(0, int(os.getenv("RATE_CACHE_TTL_SECONDS", "3600")))
STATIC_DIR = ROOT / "static"

_cache: dict[str, tuple[float, Any]] = {}
_cache_lock = asyncio.Lock()


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.http = httpx.AsyncClient(timeout=12.0, follow_redirects=True)
    yield
    await app.state.http.aclose()


app = FastAPI(title="Bluebird Currency", version="1.0.0", lifespan=lifespan)
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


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
async def converter_page() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")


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
