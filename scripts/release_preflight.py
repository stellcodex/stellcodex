#!/usr/bin/env python3
"""Read-only release checks for the browser-facing StellCodex origin."""

import argparse
from http.client import HTTPException
from http.cookies import CookieError, SimpleCookie
import json
import sys
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


class NoRedirect(HTTPRedirectHandler):
    # OAuth state, authorization URLs and any cookies must never be followed,
    # printed, or sent by this probe to a different origin.
    def redirect_request(self, *_args, **_kwargs):
        return None


class CheckFailed(Exception):
    pass


def origin_from_argument(value, allow_loopback_http=False):
    url = urlsplit(value)
    if (
        not url.hostname or url.username is not None or url.password is not None
        or url.path not in ("", "/") or url.query or url.fragment
    ):
        raise CheckFailed("Provide a site origin without a path, query or credentials")
    _ = url.port
    if url.scheme == "https":
        return f"https://{url.netloc}"
    if (
        url.scheme == "http" and allow_loopback_http
        and url.hostname in {"localhost", "127.0.0.1", "::1"}
    ):
        return f"http://{url.netloc}"
    raise CheckFailed("Use HTTPS or explicitly enable loopback HTTP")


def check_health(opener, origin):
    try:
        with opener.open(Request(origin + "/api/v1/health"), timeout=12) as response:
            if response.status != 200 or response.headers.get_content_type() != "application/json":
                raise CheckFailed(f"Same-origin API health returned HTTP {response.status}, not JSON health")
            data = json.loads(response.read(65536))
            if not isinstance(data, dict) or data.get("status") != "ok":
                raise CheckFailed("Same-origin API did not report healthy")
    except HTTPError as exc:
        raise CheckFailed(f"Same-origin API health returned HTTP {exc.code}") from None


def check_google_headers(origin, location, set_cookies):
    target = urlsplit(location)
    if (
        target.scheme != "https" or target.netloc != "accounts.google.com"
        or target.path != "/o/oauth2/v2/auth"
    ):
        raise CheckFailed("Google start did not redirect to the expected Google OAuth endpoint")
    query = parse_qs(target.query, max_num_fields=32)
    if query.get("redirect_uri") != [origin + "/api/v1/auth/google/callback"]:
        raise CheckFailed("Google callback does not match this site's exact origin")
    states = query.get("state", [])
    if len(states) != 1 or not states[0]:
        raise CheckFailed("Google authorization response did not include OAuth state")
    try:
        for raw_cookie in set_cookies:
            cookies = SimpleCookie()
            cookies.load(raw_cookie)
            for cookie in cookies.values():
                if (
                    cookie.value == states[0] and cookie["httponly"]
                    and cookie["samesite"].lower() == "lax" and cookie["path"] == "/"
                    and not cookie["domain"]
                    and (not origin.startswith("https://") or cookie["secure"])
                ):
                    return
    except CookieError:
        raise CheckFailed("Google OAuth state cookie was malformed") from None
    raise CheckFailed("Google OAuth state cookie lacks the required scope or flags")


def check_google(opener, origin):
    try:
        with opener.open(Request(origin + "/api/v1/auth/google/start"), timeout=12) as response:
            raise CheckFailed(f"Google start returned HTTP {response.status} instead of a redirect")
    except HTTPError as response:
        with response:
            if response.code != 302:
                raise CheckFailed(f"Google start returned HTTP {response.code} instead of a redirect") from None
            check_google_headers(
                origin,
                response.headers.get("Location", ""),
                response.headers.get_all("Set-Cookie", []),
            )


def main(args=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("origin", help="The exact HTTPS origin users will open")
    parser.add_argument("--allow-loopback-http", action="store_true", help="Local development only")
    opt = parser.parse_args(args)
    try:
        origin = origin_from_argument(opt.origin, opt.allow_loopback_http)
        opener = build_opener(NoRedirect())
        check_health(opener, origin)
        print("PASS: same-origin API health", flush=True)
        check_google(opener, origin)
        print("PASS: same-origin Google callback and state-cookie settings", flush=True)
    except CheckFailed as exc:
        print(f"FAIL: {exc}", file=sys.stderr)
        return 1
    except (URLError, TimeoutError, HTTPException, ValueError, OSError) as exc:
        # Do not include full URLs, headers, response bodies, or credentials.
        print(f"FAIL: request or response could not be verified ({type(exc).__name__})", file=sys.stderr)
        return 1
    print("Preflight only: an interactive Google login, STEP upload and Viewer test are still required.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
