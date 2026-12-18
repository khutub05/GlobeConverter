from unittest import TestCase
from unittest.mock import patch

from fastapi.testclient import TestClient

from backend.main import HISTORY_API_BASE_URL, app


class CurrencyApiTests(TestCase):
    def setUp(self) -> None:
        self.client = TestClient(app)
        self.client.__enter__()

    def tearDown(self) -> None:
        self.client.__exit__(None, None, None)

    def test_public_landing_links_directly_to_converter(self) -> None:
        response = self.client.get("/")

        self.assertEqual(response.status_code, 200)
        self.assertIn('href="/app"', response.text)
        self.assertNotIn("Sign in", response.text)
        self.assertNotIn("Create account", response.text)

    def test_converter_is_available_without_authentication(self) -> None:
        response = self.client.get("/app")

        self.assertEqual(response.status_code, 200)
        self.assertIn("Currency dashboard", response.text)

    def test_converter_document_is_public(self) -> None:
        response = self.client.get("/static/index.html")

        self.assertEqual(response.status_code, 200)
        self.assertIn("Currency dashboard", response.text)

    def test_auth_routes_are_removed(self) -> None:
        self.assertEqual(self.client.get("/login").status_code, 404)
        self.assertEqual(self.client.get("/register").status_code, 404)
        self.assertEqual(self.client.post("/api/auth/login").status_code, 404)
        self.assertEqual(self.client.post("/api/auth/register").status_code, 404)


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