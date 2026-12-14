# Bluebird Currency

A responsive currency converter with broad international currency coverage, historical charts, fee estimates, and a FastAPI backend. Current reference rates come from the public ExchangeRate-API open endpoint; no API key is required. Frankfurter supplies historical charts for the currencies it supports.

## Project layout

- `backend/` contains the FastAPI application, account/session logic, and currency API.
- `static/` contains the public landing page, authenticated converter, registration, and login pages with their browser assets.
- `tests/` contains API and account-flow regression tests.
- `manage.py` is the local `runserver` entry point.
- `.env` and `data/` are local configuration and account data; both stay out of source control.
- `.venv/` is the single project Python environment; recreate it from `requirements.txt` when needed.

## Run locally

1. Create and activate a virtual environment:

   ```powershell
   py -m venv .venv
   .\.venv\Scripts\Activate.ps1
   ```

2. Create your local configuration and set a private signing key. Keep `.env` out of source control:

   ```powershell
   Copy-Item .env.example .env
   $rng = New-Object System.Security.Cryptography.RNGCryptoServiceProvider
   $bytes = New-Object byte[] 48
   $rng.GetBytes($bytes)
   [Convert]::ToBase64String($bytes)
   ```

   Put the generated value in `APP_SECRET_KEY` in `.env`.

3. Install dependencies and start the server:

   ```powershell
   python -m pip install -r requirements.txt
   python manage.py runserver
   ```

4. Open http://127.0.0.1:8000. You can also pass an address, for example `python manage.py runserver 0.0.0.0:8080`.

The app reads `.env` in the project root. `.env.example` documents the available settings. The included `.env` uses public rate endpoints and a one-hour in-memory cache. The selector includes the available currency codes from the broad rate feed, covering more than 150 currencies. Daily current rates and the narrower historical-rate coverage are shown separately in the app.

## Accounts

The public landing page at `/` introduces the product and current rate context. Visitors choose **Sign in** at `/login` or **Create account** at `/register`; the full converter is only available at `/app` after authentication. User records are stored in the ignored `data/accounts.sqlite3` database. Passwords are hashed with Argon2, and sign-in uses a signed, HTTP-only, SameSite=Lax cookie. Set `SESSION_COOKIE_SECURE=true` when serving the app over HTTPS. Email verification and password recovery are not included yet.

The public landing uses a Three.js scene loaded from jsDelivr; no Node.js build step is required.

## Netlify frontend demo

Deploy this repository to Netlify using the included `netlify.toml`:

1. Push the project to GitHub.
2. In Netlify, choose **Add new project** → **Import an existing project**.
3. Select the repository.
4. Use the detected build settings: publish directory `static`, no build command.
5. Deploy the site.

This publishes the static HTML/CSS/JavaScript demo. Account and currency data use browser-side demo fallbacks because Netlify is not running the FastAPI or SQLite backend. The full authenticated API version should be deployed on Render or Railway instead.

## Tests

Run the API tests with `python -m unittest discover -s tests`.
GitHub Actions runs this suite on Python 3.11 and 3.12 for every push and pull request.

## API

- `GET /api/health`
- `GET /api/currencies`
- `GET /api/convert?amount=100&from_currency=USD&to_currency=EUR`
- `GET /api/history?from_currency=USD&to_currency=EUR&days=30`

Rates are reference rates, not guaranteed transaction quotes. The provider updates on business days, so the latest available rate may not be from today.