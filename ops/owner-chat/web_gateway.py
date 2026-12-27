"""Isolated web entry point for the canonical inference-only gateway."""
import os
from http.server import ThreadingHTTPServer
from gateway import Handler

BIND = ("127.0.0.1", 7078)

def main():
    if not os.environ.get("STELLCODEX_PLATFORM_OWNER_EMAIL", "").strip():
        raise SystemExit("Owner not configured")
    ThreadingHTTPServer(BIND, Handler).serve_forever()

if __name__ == "__main__":
    main()
