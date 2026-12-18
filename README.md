# Bluebird Currency

A responsive currency converter with broad international currency coverage, historical charts, fee estimates, and a FastAPI backend. Current reference rates come from the public ExchangeRate-API open endpoint; no API key is required. Frankfurter supplies historical charts for the currencies it supports.

## Project layout

- `backend/` contains the FastAPI application and currency API.
- `static/` contains the public landing page, converter, and browser assets.
- `tests/` contains API regression tests.
- `manage.py` is the local `runserver` entry point.
- `.env` is optional local rate-provider configuration and stays out of source control.
- `.venv/` is the single project Python environment; recreate it from `requirements.txt` when needed.

## Run locally

1. Create and activate a virtual environment:

   ```powershell
   py -m venv .venv
   .\.venv\Scripts\Activate.ps1
   ```

2. Optionally create `.env` to override the public rate-provider URLs or cache duration:

   ```powershell
   Copy-Item .env.example .env
   ```

3. Install dependencies and start the server:

   ```powershell
   python -m pip install -r requirements.txt
   python manage.py runserver
   ```

4. Open http://127.0.0.1:8000. You can also pass an address, for example `python manage.py runserver 0.0.0.0:8080`.

The app reads optional settings from `.env` in the project root. `.env.example` documents the available rate-provider settings. The selector includes more than 150 currency codes from the broad rate feed. Current rates and the narrower historical-rate coverage are shown separately.

## Public access

The landing page at `/` is public, and the converter is available to everyone at `/app` with no account required. Saved pairs, recent conversions, rate alerts, selected currencies, and the last amount are stored in the browser's local storage on that device. Rate alerts are checked while the converter page is open; browser notifications are optional.

The public landing uses a Three.js scene loaded from jsDelivr; no Node.js build step is required.

## Netlify frontend demo

Deploy this repository to Netlify using the included `netlify.toml`:

1. Push the project to GitHub.
2. In Netlify, choose **Add new project** → **Import an existing project**.
3. Select the repository.
4. Use the detected build settings: publish directory `static`, no build command.
5. Deploy the site.

This publishes the static HTML/CSS/JavaScript demo. Currency requests use the frontend demo fallback when the FastAPI backend is unavailable. For live provider-backed rates, deploy the FastAPI app to a Python host instead.

## Tests

Run the API tests with `python -m unittest discover -s tests`.
GitHub Actions runs this suite on Python 3.11 and 3.12 for every push and pull request.

## API

- `GET /api/health`
- `GET /api/currencies`
- `GET /api/convert?amount=100&from_currency=USD&to_currency=EUR`
- `GET /api/history?from_currency=USD&to_currency=EUR&days=30`

Rates are reference rates, not guaranteed transaction quotes. The provider updates on business days, so the latest available rate may not be from today.