from unittest import TestCase
from unittest.mock import patch
from pathlib import Path
import tempfile

from fastapi.testclient import TestClient

from backend.main import HISTORY_API_BASE_URL, app


class CurrencyApiTests(TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.database_patcher = patch("backend.main.DATABASE_PATH", Path(self.temp_dir.name) / "accounts.sqlite3")
        self.database_patcher.start()
        self.client = TestClient(app)
        self.client.__enter__()

    def tearDown(self) -> None:
        self.client.__exit__(None, None, None)
        self.database_patcher.stop()
        self.temp_dir.cleanup()

    def create_account(self, username="riverlight", email="river@example.com", password="Cloudwater42!"):
        return self.client.post("/api/auth/register", json={
            "username": username,
            "email": email,
            "password": password,
        })

    def test_registration_hashes_password_and_rejects_duplicate_account(self) -> None:
        response = self.create_account()

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["username"], "riverlight")
        self.assertNotIn("password", response.json())
        self.assertNotIn("password_hash", response.json())
        duplicate = self.create_account(username="RiverLight", email="another@example.com")
        self.assertEqual(duplicate.status_code, 409)

    def test_login_accepts_username_or_email_and_logout_clears_session(self) -> None:
        self.create_account()

        username_login = self.client.post("/api/auth/login", json={"identifier": "riverlight", "password": "Cloudwater42!"})
        self.assertEqual(username_login.status_code, 200)
        cookie = username_login.headers["set-cookie"]
        self.assertIn("HttpOnly", cookie)
        self.assertIn("SameSite=lax", cookie)
        self.assertEqual(self.client.get("/api/auth/me").json()["user"]["email"], "river@example.com")

        self.client.post("/api/auth/logout")
        self.assertIsNone(self.client.get("/api/auth/me").json()["user"])
        email_login = self.client.post("/api/auth/login", json={"identifier": "RIVER@example.com", "password": "Cloudwater42!"})
        self.assertEqual(email_login.status_code, 200)
        self.assertEqual(self.client.get("/api/auth/me").json()["user"]["username"], "riverlight")

    def test_login_rejects_incorrect_password_without_setting_session(self) -> None:
        self.create_account()

        response = self.client.post("/api/auth/login", json={"identifier": "riverlight", "password": "not-the-password"})

        self.assertEqual(response.status_code, 401)
        self.assertNotIn("set-cookie", response.headers)
        self.assertIsNone(self.client.get("/api/auth/me").json()["user"])

    def test_registration_validates_username_email_and_password(self) -> None:
        response = self.create_account(username="two words", email="not-an-email", password="short")

        self.assertEqual(response.status_code, 422)

    def test_auth_pages_are_served(self) -> None:
        self.assertEqual(self.client.get("/register").status_code, 200)
        self.assertEqual(self.client.get("/login").status_code, 200)

    def test_public_landing_is_available_before_registration(self) -> None:
        response = self.client.get("/")

        self.assertEqual(response.status_code, 200)
        self.assertIn('href="/login"', response.text)
        self.assertIn('href="/register"', response.text)
        self.assertNotIn('id="preview-form"', response.text)

    def test_converter_redirects_new_visitors_to_registration(self) -> None:
        response = self.client.get("/app", follow_redirects=False)

        self.assertEqual(response.status_code, 303)
        self.assertEqual(response.headers["location"], "/register")

    def test_converter_document_cannot_be_loaded_directly_without_login(self) -> None:
        response = self.client.get("/static/index.html", follow_redirects=False)

        self.assertEqual(response.status_code, 303)
        self.assertEqual(response.headers["location"], "/register")

    def test_converter_redirects_registered_signed_out_visitors_to_login(self) -> None:
        self.create_account()

        response = self.client.get("/app", follow_redirects=False)

        self.assertEqual(response.status_code, 303)
        self.assertEqual(response.headers["location"], "/login")

    def test_converter_serves_only_after_login(self) -> None:
        self.create_account()
        self.client.post("/api/auth/login", json={"identifier": "riverlight", "password": "Cloudwater42!"})

        response = self.client.get("/app")
        direct_response = self.client.get("/static/index.html")

        self.assertEqual(response.status_code, 200)
        self.assertIn("Currency dashboard", response.text)
        self.assertEqual(direct_response.status_code, 200)

    def test_convert_returns_amount_and_reference_rate(self) -> None:
        async def provider(path, params=None, ttl=None, base_url=None):
            return {"time_last_update_unix": 1797206551, "rates": {"USD": 1, "EUR": 0.92}}

        with patch("backend.main._cached_json", side_effect=provider):
            response = self.client.get("/api/convert", params={"amount": 125, "from_currency": "usd", "to_currency": "eur"})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {
            "amount": 125,
            "from": "USD",
            "to": "EUR",
            "rate": 0.92,
            "result": 115.0,
            "date": "2026-12-14",
        })

    def test_same_currency_uses_one_to_one_rate(self) -> None:
        async def provider(path, params=None, ttl=None, base_url=None):
            return {"rates": {"USD": 1, "EUR": 0.92}}

        with patch("backend.main._cached_json", side_effect=provider) as mocked_provider:
            response = self.client.get("/api/convert", params={"amount": 50, "from_currency": "USD", "to_currency": "USD"})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["result"], 50)
        self.assertEqual(mocked_provider.call_count, 1)

    def test_unsupported_currency_is_rejected(self) -> None:
        async def provider(path, params=None, ttl=None, base_url=None):
            return {"rates": {"USD": 1, "EUR": 0.92}}

        with patch("backend.main._cached_json", side_effect=provider):
            response = self.client.get("/api/convert", params={"amount": 1, "from_currency": "USD", "to_currency": "ZZZ"})

        self.assertEqual(response.status_code, 422)

    def test_history_returns_sorted_daily_rates(self) -> None:
        async def provider(path, params=None, ttl=None, base_url=None):
            if base_url == HISTORY_API_BASE_URL:
                if path == "currencies":
                    return {"USD": "US Dollar", "EUR": "Euro"}
                return {"rates": {"2026-12-10": {"EUR": 0.93}, "2026-12-09": {"EUR": 0.91}}}
            if path == "USD":
                return {"rates": {"USD": 1, "EUR": 0.92}}
            return {"rates": {"USD": 1, "EUR": 0.92}}

        with patch("backend.main._cached_json", side_effect=provider):
            response = self.client.get("/api/history", params={"from_currency": "USD", "to_currency": "EUR", "days": 30})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["rates"], [
            {"date": "2026-12-09", "rate": 0.91},
            {"date": "2026-12-10", "rate": 0.93},
        ])

    def test_currency_catalog_accepts_at_least_150_codes(self) -> None:
        codes = [f"A{chr(65 + index // 26)}{chr(65 + index % 26)}" for index in range(150)]

        async def provider(path, params=None, ttl=None, base_url=None):
            return {"rates": {code: 1 for code in codes}}

        with patch("backend.main._cached_json", side_effect=provider):
            response = self.client.get("/api/currencies")

        self.assertEqual(response.status_code, 200)
        self.assertGreaterEqual(len(response.json()), 150)

    def test_history_is_empty_for_currency_not_supported_by_history_provider(self) -> None:
        async def provider(path, params=None, ttl=None, base_url=None):
            if base_url == HISTORY_API_BASE_URL:
                return {"USD": "US Dollar", "EUR": "Euro"}
            return {"rates": {"USD": 1, "AFN": 66}}

        with patch("backend.main._cached_json", side_effect=provider):
            response = self.client.get("/api/history", params={"from_currency": "USD", "to_currency": "AFN", "days": 30})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["rates"], [])