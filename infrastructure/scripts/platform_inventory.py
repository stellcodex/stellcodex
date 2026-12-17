"""Build the public, repo-only inventory; do not read local config or credentials."""

import argparse
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / "docs" / "BAGIMLILIK-ENVANTERI.md"


def text(path):
    return (ROOT / path).read_text(encoding="utf-8")


def digest(path):
    return hashlib.sha256((ROOT / path).read_bytes()).hexdigest()


def inventory():
    manifest = json.loads(text("frontend/package.json"))
    lock = json.loads(text("frontend/package-lock.json"))
    out = [
        "# StellCodex bağımlılık envanteri",
        "",
        "Bu dosya repodaki tanımlardan üretilir. Kurulu veya çalışan bileşenleri doğrulamaz.",
        "İşlevler, arıza sınırları ve çalışma durumu: [Sistem envanteri](SISTEM-ENVANTERI.md).",
        "",
        "## Web",
        "",
        f"- Node.js aralığı: `{manifest['engines']['node']}`",
        f"- Çözülmüş paket kayıtları: {sum(bool(key) for key in lock['packages'])}",
        f"- `frontend/package-lock.json` SHA-256: `{digest('frontend/package-lock.json')}`",
        "",
    ]
    for section, title in (("dependencies", "Çalışma zamanı"), ("devDependencies", "Derleme ve test")):
        out += [f"### {title}", ""]
        for name, version in sorted(manifest.get(section, {}).items()):
            installed = lock["packages"].get(f"node_modules/{name}", {}).get("version", "—")
            out.append(f"- `{name}`: `{version}` (kilitli: `{installed}`)")
        out.append("")
    for path in ("backend/requirements.txt", "requirements-worker.txt"):
        out += [f"## Python: `{path}`", ""]
        for dep in text(path).splitlines():
            dep = dep.split("#", 1)[0].strip()
            if dep:
                out.append(f"- `{dep}`")
        out.append("")
    out += ["## Konteyner tanımları", ""]
    for path in ("frontend/Dockerfile", "backend/Dockerfile", "backend/Dockerfile.backend", "backend/Dockerfile.worker"):
        out += [
            f"- `{path}` SHA-256: `{digest(path)}`",
            *[f"  - `{line.strip()}`" for line in text(path).splitlines()
              if line.startswith("FROM ") or (line.startswith("ENV ") and "_VERSION=" in line)],
        ]
    out += ["", "## İş akışları", ""]
    for path in sorted((ROOT / ".github/workflows").glob("*.yml")):
        name = path.relative_to(ROOT)
        out.append(f"- `{name.as_posix()}` SHA-256: `{digest(name)}`")
    return "\n".join(out) + "\n"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    expected = inventory()
    if args.check:
        if not OUTPUT.exists() or OUTPUT.read_bytes() != expected.encode("utf-8"):
            parser.exit(1, "Envanter güncel değil. Depo kökünde python infrastructure/scripts/platform_inventory.py çalıştırın.\n")
        print("Sistem bağımlılık envanteri güncel.")
    else:
        OUTPUT.write_bytes(expected.encode("utf-8"))
        print("docs/BAGIMLILIK-ENVANTERI.md güncellendi.")


if __name__ == "__main__":
    main()
