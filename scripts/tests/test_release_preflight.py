from unittest import TestCase
from urllib.parse import urlencode

from scripts.release_preflight import CheckFailed, check_google_headers, origin_from_argument


ORIGIN = "https://staging.example.com"
CALLBACK = ORIGIN + "/api/v1/auth/google/callback"


def google_location(callback=CALLBACK, host="accounts.google.com"):
    return f"https://{host}/o/oauth2/v2/auth?" + urlencode({
        "redirect_uri": callback,
        "state": "synthetic-state",
    })


class PreflightTests(TestCase):
    def test_refuses_http_external_origin_and_credentials(self):
        for origin in ("http://staging.example.com", "https://user:pass@staging.example.com"):
            with self.subTest(origin=origin), self.assertRaises(CheckFailed):
                origin_from_argument(origin, allow_loopback_http=True)

    def test_loopback_requires_explicit_opt_in(self):
        with self.assertRaises(CheckFailed):
            origin_from_argument("http://localhost:3010")
        self.assertEqual("http://localhost:3010", origin_from_argument("http://localhost:3010", True))

    def test_google_headers_require_matching_callback(self):
        with self.assertRaisesRegex(CheckFailed, "exact origin"):
            check_google_headers(ORIGIN, google_location("https://other.example.com/api/v1/auth/google/callback"), [])

    def test_google_headers_require_exact_provider(self):
        with self.assertRaisesRegex(CheckFailed, "expected Google OAuth"):
            check_google_headers(ORIGIN, google_location(host="accounts.google.com.example.com"), [])

    def test_https_state_cookie_has_to_be_secure_host_only_and_lax(self):
        valid = "oauth-state=synthetic-state; HttpOnly; Secure; SameSite=lax; Path=/"
        check_google_headers(ORIGIN, google_location(), [valid])
        for bad in (valid.replace("Secure; ", ""), valid + "; Domain=example.com", valid.replace("synthetic-state", "different")):
            with self.subTest(cookie=bad), self.assertRaisesRegex(CheckFailed, "required scope or flags"):
                check_google_headers(ORIGIN, google_location(), [bad])
