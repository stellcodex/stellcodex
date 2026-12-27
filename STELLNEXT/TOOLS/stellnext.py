#!/usr/bin/env python3
"""Offline STELLNEXT governance validator; Python 3.10+, standard library only."""
from __future__ import annotations

import argparse
from datetime import date, datetime, timezone
import json
import math
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
RULE_FILES = (
    "RULES/01_CORE_RULES.md",
    "RULES/02_UX_VISUAL_RULES.md",
    "RULES/03_AI_PROACTIVE_RULES.md",
)
GOAL_FILES = {
    "01_PLANLANANLAR/ROADMAP.md": "PLANNED",
    "02_DEVAM_EDENLER/README.md": "IN_PROGRESS",
    "03_TAMAMLANANLAR/README.md": "COMPLETED",
}
REQUIRED = (
    "README.md", "ARCHITECTURE.md", "MONETIZATION.md", "SYSTEM_IMPROVEMENTS.md",
    "RULES/00_RULE_ENGINE.md", *RULE_FILES, "RULES/04_CUSTOM_RULES_TEMPLATE.md",
    "RULES/CHANGELOG.md", "01_PLANLANANLAR/README.md", *GOAL_FILES,
    "TOOLS/README.md", "TOOLS/stellnext.py", "TOOLS/test_stellnext.py",
)
MODULES = {
    "ALL", "STELLCODEX", "STELL_AI", "ORCHESTRA", "INFRA", "SECURITY", "QUOTA",
    "DOC", "OFFICE", "FILES", "CAD", "STUDIO", "GAMES", "MACROS", "GOVERNANCE",
}
PRIORITIES = {"P0", "P1", "P2"}
KINDS = {"runtime", "security", "release", "business", "ux", "contract"}
ENVIRONMENTS = {"local-execution", "isolated-staging", "production", "clean-room"}
RULE_ID = re.compile(r"[A-Z][A-Z0-9]*-[0-9]{3,}")
GOAL_ID = re.compile(r"G-[0-9]{3,}")
CRITERION_ID = re.compile(r"C[0-9]{2,}")
VERSION = re.compile(r"(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)")
KEY = re.compile(r"[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+")
REQUIRED_CORE = {f"CORE-{i:03d}" for i in range(1, 10)}
FORBIDDEN_PLACEHOLDER = re.compile(r"\b(?:TODO|TBD|FIXME)\b|buraya eklenecek", re.I)


class AuditError(ValueError):
    pass


def require(condition, message):
    if not condition:
        raise AuditError(message)


def nonempty(value):
    return isinstance(value, str) and bool(value.strip()) and not FORBIDDEN_PLACEHOLDER.search(value)


def obj(value, keys, label):
    require(isinstance(value, dict), f"{label}: nesne gerekli")
    require(set(value) == set(keys), f"{label}: alanlar eksik veya beklenmeyen: {set(value) ^ set(keys)}")


def text_fields(record, names, label):
    for name in names:
        require(nonempty(record.get(name)), f"{label}: {name} boş/geçersiz")


def match(pattern, value):
    return isinstance(value, str) and bool(pattern.fullmatch(value))


def list_of_unique_strings(value):
    return isinstance(value, list) and all(nonempty(x) for x in value) and len(set(value)) == len(value)


def modules(value, label):
    require(list_of_unique_strings(value) and bool(value) and set(value) <= MODULES,
            f"{label}: geçersiz/tekrarlı modül listesi")
    require("ALL" not in value or value == ["ALL"], f"{label}: ALL tek başına olmalı")


def strictly_json(text):
    def unique_pairs(pairs):
        out = {}
        for key, value in pairs:
            require(key not in out, f"JSON anahtarı tekrar ediyor: {key}")
            out[key] = value
        return out
    def bad_constant(value):
        raise AuditError(f"JSON sonlu olmayan sayı: {value}")
    return json.loads(text, object_pairs_hook=unique_pairs, parse_constant=bad_constant)


def extract(source, fence, label):
    blocks = re.findall(r"^\x60{3}" + re.escape(fence) + r"\s*\n(.*?)^\x60{3}\s*$",
                        source, re.M | re.S)
    require(len(blocks) == 1, f"{label}: tam bir {fence} bloğu gerekli")
    data = strictly_json(blocks[0])
    require(isinstance(data, list), f"{label}: kayıtlar JSON dizisi olmalı")
    return data


def read(root, rel):
    path = root / rel
    require(path.is_file() and not path.is_symlink() and path.resolve().is_relative_to(root.resolve()),
            f"Eksik veya güvenli kapsam dışında dosya: {rel}")
    return path.read_text(encoding="utf-8")


def numeric(value):
    return type(value) in (int, float) and (type(value) is int or math.isfinite(value))


def constraint(c, label):
    obj(c, ("key", "op", "value"), label)
    require(match(KEY, c["key"]), f"{label}: normalize policy key gerekli")
    require(c["op"] in ("eq", "min", "max"), f"{label}: eq/min/max gerekli")
    v = c["value"]
    require(numeric(v) or (c["op"] == "eq" and (type(v) is bool or nonempty(v))),
            f"{label}: sonlu sayı veya eq için bool/metin gerekli")


def rule(r):
    obj(r, ("id", "title", "priority", "modules", "version", "verification", "constraints", "requirement"), "kural")
    label = r["id"]
    require(match(RULE_ID, label) and not label.startswith("G-"), "Geçersiz kural ID")
    text_fields(r, ("title", "verification", "requirement"), label)
    require(r["priority"] in PRIORITIES, f"{label}: öncelik geçersiz")
    require(match(VERSION, r["version"]), f"{label}: semver geçersiz")
    modules(r["modules"], label)
    require(isinstance(r["constraints"], list) and bool(r["constraints"]),
            f"{label}: en az bir policy constraint gerekli")
    seen = set()
    for c in r["constraints"]:
        constraint(c, label)
        k = (c["key"], c["op"])
        require(k not in seen, f"{label}: aynı constraint tekrarı {k}")
        seen.add(k)


def overlaps(a, b):
    return "ALL" in a or "ALL" in b or bool(set(a) & set(b))


def equal(a, b):
    return (numeric(a) and numeric(b) and a == b) or (type(a) is type(b) and a == b)


def incompatible(a, b):
    if a["key"] != b["key"]:
        return False
    x, y = a["value"], b["value"]
    p, q = a["op"], b["op"]
    if p == q == "eq":
        return not equal(x, y)
    if p == "eq":
        return not numeric(x) or (x < y if q == "min" else x > y)
    if q == "eq":
        return incompatible(b, a)
    if p == q:
        return False
    return (x > y) if p == "min" else (y > x)


def scan_rules(sources):
    indexed = {}
    entries = []
    for path, contents in sources.items():
        require(not FORBIDDEN_PLACEHOLDER.search(contents), f"Boş yer tutucu: {path}")
        records = extract(contents, "stellnext-rules", path)
        require(records, f"{path}: boş normatif kural dosyası")
        for r in records:
            rule(r)
            rid = r["id"]
            require(rid not in indexed, f"Tekrar kural ID: {rid}")
            if path.startswith("RULES/RULE-"):
                require(path == f"RULES/RULE-{rid}.md" and len(records) == 1,
                        f"{path}: dosya adı ile ID uyuşmuyor")
            indexed[rid] = (r, path)
            for c in r["constraints"]:
                entries.append((r, c))
    for i, (a, x) in enumerate(entries):
        for b, y in entries[i + 1:]:
            require(not (overlaps(a["modules"], b["modules"]) and incompatible(x, y)),
                    f"Çakışma: {a['id']} ({a['priority']}) / {b['id']} ({b['priority']}), {x['key']}; STOP")
    return indexed


def utc(value, label):
    require(isinstance(value, str) and value.endswith("Z"), f"{label}: UTC ISO-8601 Z gerekli")
    try:
        parsed = datetime.fromisoformat(value[:-1] + "+00:00")
    except ValueError as exc:
        raise AuditError(f"{label}: geçersiz tarih") from exc
    require("T" in value, f"{label}: saat gerekli")
    return parsed


def active_metadata(a, label):
    obj(a, ("assignee", "approved_by", "approved_at", "started_at", "next_review_at", "blockers", "scope_ref"), label)
    text_fields(a, ("assignee", "approved_by", "scope_ref"), label)
    approved = utc(a["approved_at"], label)
    started = utc(a["started_at"], label)
    review = utc(a["next_review_at"], label)
    require(approved <= started <= review, f"{label}: onay/başlangıç/review sırası hatalı")
    require(list_of_unique_strings(a["blockers"]), f"{label}: blocker listesi geçersiz")
    return started


def goal(g, stage):
    base = {"id", "title", "status", "priority", "owner", "modules", "dependencies", "outcome", "scope", "criteria"}
    require(isinstance(g, dict), "Hedef nesne olmalı")
    label = g.get("id")
    require(match(GOAL_ID, label), "Geçersiz hedef ID")
    expected = base | ({"active"} if stage != "PLANNED" else set())
    if stage == "COMPLETED":
        expected |= {"completion", "evidence"}
    elif stage == "IN_PROGRESS" and "evidence" in g:
        expected.add("evidence")
    obj(g, expected, label)
    require(g["status"] == stage, f"{label}: dosya/status uyuşmuyor")
    require(g["priority"] in PRIORITIES, f"{label}: öncelik geçersiz")
    text_fields(g, ("title", "owner", "outcome", "scope"), label)
    modules(g["modules"], label)
    require(list_of_unique_strings(g["dependencies"]) and all(match(GOAL_ID, d) for d in g["dependencies"]),
            f"{label}: dependency hatalı")
    require(isinstance(g["criteria"], list) and g["criteria"], f"{label}: DoD gerekli")
    criteria = {}
    for c in g["criteria"]:
        obj(c, ("id", "kind", "test"), label)
        require(match(CRITERION_ID, c["id"]) and c["id"] not in criteria, f"{label}: kriter ID hatalı")
        require(c["kind"] in KINDS and nonempty(c["test"]), f"{label}: kriter kind/test hatalı")
        criteria[c["id"]] = c["kind"]
    require("runtime" in criteria.values(), f"{label}: runtime DoD gerekli")
    if stage == "PLANNED":
        return
    started = active_metadata(g["active"], label)
    observed = []
    producers = set()
    evidences = g.get("evidence", [])
    require(isinstance(evidences, list), f"{label}: evidence listesi gerekli")
    seen = set()
    for e in evidences:
        obj(e, ("criterion_id", "kind", "result", "environment", "observed_at", "commit",
                "artifact_ref", "artifact_sha256", "producer", "reviewer", "summary"), label)
        cid = e["criterion_id"]
        require(cid in criteria and cid not in seen and e["kind"] == criteria[cid],
                f"{label}: kriter kanıtı tekrar/uyumsuz")
        seen.add(cid)
        require(e["result"] in {"PASS", "FAIL", "UNKNOWN"}, f"{label}: evidence result hatalı")
        require(e["environment"] in ENVIRONMENTS, f"{label}: gerçek hedef ortamı gerekli")
        timestamp = utc(e["observed_at"], label)
        require(started <= timestamp, f"{label}: başlangıç öncesi evidence")
        observed.append(timestamp)
        text_fields(e, ("producer", "reviewer", "summary"), label)
        require(e["producer"] != e["reviewer"], f"{label}: bağımsız reviewer gerekli")
        producers.add(e["producer"])
        require(match(re.compile(r"(?:[0-9a-f]{40}|[0-9a-f]{64})"), e["commit"]), f"{label}: full commit SHA gerekli")
        require(match(re.compile(r"[0-9a-f]{64}"), e["artifact_sha256"]), f"{label}: artifact hash gerekli")
        require(match(re.compile(r"evidence:[A-Za-z0-9._-]+"), e["artifact_ref"]), f"{label}: opak evidence referansı gerekli")
    if stage == "COMPLETED":
        require(not g["active"]["blockers"], f"{label}: açık blocker ile kapanamaz")
        require(seen == set(criteria) and all(e["result"] == "PASS" for e in evidences),
                f"{label}: her kriter için PASS evidence gerekli")
        c = g["completion"]
        obj(c, ("approved_by", "approved_at", "closed_at", "release_ref", "notification_event_id"), label)
        text_fields(c, ("approved_by", "release_ref", "notification_event_id"), label)
        approved = utc(c["approved_at"], label)
        closed = utc(c["closed_at"], label)
        require(max(observed) <= approved <= closed, f"{label}: kanıt/onay/kapanış sırası hatalı")
        require(c["approved_by"] not in producers, f"{label}: kapanışta self-approval yasak")


def scan_goals(sources):
    indexed = {}
    notifications = set()
    for path, contents in sources.items():
        stage = GOAL_FILES[path]
        for g in extract(contents, "stellnext-goals", path):
            goal(g, stage)
            gid = g["id"]
            require(gid not in indexed, f"Tekrar hedef ID: {gid}")
            indexed[gid] = g
            if stage == "COMPLETED":
                event = g["completion"]["notification_event_id"]
                require(event not in notifications, f"Tekrar completion notification: {event}")
                notifications.add(event)
    visiting, visited = set(), set()
    def traverse(gid):
        require(gid in indexed, f"Bilinmeyen bağımlılık: {gid}")
        require(gid not in visiting, f"Bağımlılık döngüsü: {gid}")
        if gid in visited:
            return
        visiting.add(gid)
        g = indexed[gid]
        for dep in g["dependencies"]:
            traverse(dep)
            require(g["status"] == "PLANNED" or indexed[dep]["status"] == "COMPLETED",
                    f"{gid}: bağımlılık {dep} tamamlanmadı")
        visiting.remove(gid)
        visited.add(gid)
    for gid in indexed:
        traverse(gid)
    return indexed


def changelog_check(indexed, source):
    rows = re.findall(r"^\| (\d{4}-\d{2}-\d{2}) \| ([A-Z][A-Z0-9]*-\d{3,}) \| ([0-9.]+) \| ([^|]+) \|\s*$", source, re.M)
    found = set()
    for when, rid, version, description in rows:
        date.fromisoformat(when)
        require(match(VERSION, version) and nonempty(description), f"Changelog geçersiz: {rid}")
        require((rid, version) not in found, f"Changelog tekrarı: {rid} {version}")
        found.add((rid, version))
    for rid, (r, _) in indexed.items():
        require((rid, r["version"]) in found, f"Changelog eksik: {rid} {r['version']}")


def git(root, *args):
    completed = subprocess.run(["git", "-C", str(root.parent), *args], check=True,
                               capture_output=True, text=True, encoding="utf-8")
    return completed.stdout


def immutable_baseline(root, ref, current, rule_sources, goals):
    # Resolve once; user argument cannot become a git option.
    sha = git(root, "rev-parse", "--verify", "--end-of-options", ref + "^{commit}").strip()
    prefix = root.name + "/"
    paths = git(root, "ls-tree", "-r", "--name-only", sha, "--", prefix).splitlines()
    baseline_paths = {p.removeprefix(prefix) for p in paths}
    if not baseline_paths:
        return False
    require(set(RULE_FILES) <= baseline_paths, "Baseline eksik: normatif dosyalar yok")
    old_paths = {p for p in baseline_paths if p in RULE_FILES or re.fullmatch(r"RULES/RULE-[A-Z0-9-]+\.md", p)}
    old_sources = {p: git(root, "show", f"{sha}:{prefix}{p}") for p in old_paths}
    previous = scan_rules(old_sources)
    for rid, (r, old_path) in previous.items():
        require(rid in current, f"Kural silinemez: {rid}")
        current_rule, path = current[rid]
        if r["priority"] == "P0":
            require(current_rule == r and path == old_path and rule_sources[path] == old_sources[old_path],
                    f"P0 baseline değişimi yasak: {rid}")
        elif current_rule != r:
            require(tuple(map(int, current_rule["version"].split("."))) > tuple(map(int, r["version"].split("."))),
                    f"Version artırılmalı: {rid}")
            require(current_rule["priority"] != "P0", f"P0 yükseltme ayrı anayasa incelemesi: {rid}")
    for path, old in old_sources.items():
        if path in rule_sources and rule_sources[path] != old:
            require(any(current[rid][0] != record or current[rid][1] != old_path
                        for rid, (record, old_path) in previous.items() if old_path == path),
                    f"Normatif dosya açıklaması değişti; sürüm kaydı gerekli: {path}")
    old_changelog = git(root, "show", f"{sha}:{prefix}RULES/CHANGELOG.md")
    row_pattern = re.compile(r"^\| \d{4}-\d{2}-\d{2} \|")
    historical = {row for row in old_changelog.splitlines() if row_pattern.match(row)}
    actual = {row for row in read(root, "RULES/CHANGELOG.md").splitlines() if row_pattern.match(row)}
    require(historical <= actual, "Changelog geçmişi değiştirilemez")
    require(all(r["priority"] != "P0" or rid in previous for rid, (r, _) in current.items()),
            "Yeni P0 yalnız ayrı anayasal yönetişim")
    require(set(GOAL_FILES) <= baseline_paths, "Baseline hedef defteri eksik")
    old_goals = scan_goals({p: git(root, "show", f"{sha}:{prefix}{p}") for p in GOAL_FILES})
    for gid, g in old_goals.items():
        require(gid in goals, f"Hedef silinemez: {gid}")
        now = goals[gid]
        if g["status"] == "COMPLETED":
            require(g == now, f"Tamamlanan hedef değiştirilemez: {gid}")
        else:
            allowed = {"PLANNED": {"PLANNED", "IN_PROGRESS"},
                       "IN_PROGRESS": {"IN_PROGRESS", "COMPLETED"}}[g["status"]]
            require(now["status"] in allowed, f"Geçersiz hedef geçişi: {gid} {g['status']} -> {now['status']}")
            if now["status"] != g["status"] or g["status"] == "IN_PROGRESS":
                stable = ("criteria", "dependencies", "scope", "outcome", "modules", "title", "priority")
                require(all(now[k] == g[k] for k in stable), f"Aktif/geçiş hedefinde kapsam veya DoD değiştirilemez: {gid}")
                if g["status"] == "IN_PROGRESS":
                    require(all(now["active"][k] == g["active"][k] for k in ("started_at", "approved_at", "approved_by", "assignee", "scope_ref")),
                            f"Aktif onay geçmişi değiştirilemez: {gid}")
    require(all(g["status"] == "PLANNED" or gid in old_goals for gid, g in goals.items()),
            "Yeni hedef önce PLANNED olmalı")
    return True


def audit(root=ROOT, base_ref=None, extra=None):
    require(not root.is_symlink() and all(not (root / folder).is_symlink() for folder in
            ("RULES", "01_PLANLANANLAR", "02_DEVAM_EDENLER", "03_TAMAMLANANLAR", "TOOLS")),
            "STELLNEXT dizinleri symlink olamaz")
    for path in REQUIRED:
        body = read(root, path)
        require(body.strip(), f"Boş dosya: {path}")
        if path.endswith(".md"):
            require(not FORBIDDEN_PLACEHOLDER.search(body), f"Boş yer tutucu: {path}")
    sources = {p: read(root, p) for p in RULE_FILES}
    for p in sorted((root / "RULES").glob("RULE-*.md")):
        rel = p.relative_to(root).as_posix()
        sources[rel] = read(root, rel)
    if extra:
        sources.update(extra)
    rules = scan_rules(sources)
    require(REQUIRED_CORE <= set(rules), "Çekirdek kural eksik")
    require(all(rules[r][0]["priority"] == "P0" and rules[r][1] == RULE_FILES[0] for r in REQUIRED_CORE),
            "Çekirdek P0 öncelik/dosya hatası")
    if not extra:
        changelog_check(rules, read(root, "RULES/CHANGELOG.md"))
    goals = scan_goals({p: read(root, p) for p in GOAL_FILES})
    checked = immutable_baseline(root, base_ref, rules, sources, goals) if base_ref else None
    return rules, goals, checked


def parse_constraint(raw):
    key, op, value = raw.split(":", 2)
    try:
        parsed = strictly_json(value)
    except json.JSONDecodeError:
        parsed = value
    return {"key": key, "op": op, "value": parsed}


def new_rule(args, root=ROOT):
    r = {"id": args.id, "title": args.title, "priority": args.priority,
         "modules": args.modules.split(","), "version": "1.0.0", "verification": args.verification,
         "constraints": [parse_constraint(c) for c in args.constraint], "requirement": args.requirement}
    rule(r)
    require(r["priority"] != "P0", "P0 için anayasal owner incelemesi gerekli")
    current, _, _ = audit(root)
    require(r["id"] not in current, f"Tekrar ID: {r['id']}")
    require(all("\n" not in r[k] and "|" not in r[k] for k in ("title", "requirement", "verification")),
            "CLI başlık/açıklama tek satır olmalı; pipe kullanma")
    rel = f"RULES/RULE-{r['id']}.md"
    target = root / rel
    require(not target.exists() and not target.is_symlink(), "Kural dosyası zaten var")
    body = f"# {r['id']} — {r['title']}\n\n```stellnext-rules\n" + json.dumps([r], ensure_ascii=False, indent=2) + "\n```\n\nRuntime yürürlüğü ayrı onay ve release gate gerektirir.\n"
    audit(root, extra={rel: body})
    changelog = root / "RULES/CHANGELOG.md"
    old_log = read(root, "RULES/CHANGELOG.md")
    row = f"| {datetime.now(timezone.utc).date()} | {r['id']} | {r['version']} | {r['title']} |"
    lines = old_log.splitlines()
    positions = [i for i, line in enumerate(lines) if re.match(r"^\| \d{4}-\d{2}-\d{2} \|", line)]
    require(positions, "Changelog tablo yapısı geçersiz")
    lines.insert(positions[-1] + 1, row)
    new_log = "\n".join(lines) + "\n"
    changelog_check({**current, r["id"]: (r, rel)}, new_log)
    # Exclusive creation prevents clobber. Roll back local changes if second write fails.
    with target.open("x", encoding="utf-8") as stream:
        stream.write(body)
    try:
        require(read(root, "RULES/CHANGELOG.md") == old_log, "Changelog eş zamanlı değişti")
        changelog.write_text(new_log, encoding="utf-8")
        audit(root)
    except Exception:
        target.unlink()
        if changelog.read_text(encoding="utf-8") == new_log:
            changelog.write_text(old_log, encoding="utf-8")
        raise
    return rel


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    for command in ("audit", "status"):
        sub = commands.add_parser(command)
        sub.add_argument("--base-ref", help="PR base ref/SHA; P0, version ve state history denetimi")
    sub = commands.add_parser("new-rule")
    for field in ("id", "title", "modules", "verification", "requirement"):
        sub.add_argument("--" + field, required=True)
    sub.add_argument("--priority", required=True, choices=["P1", "P2"])
    sub.add_argument("--constraint", required=True, action="append", help="key:op:JSON-value (tekrarlanabilir)")
    args = parser.parse_args(argv)
    try:
        if args.command == "new-rule":
            print(f"Oluşturuldu: {new_rule(args)}; review/PR gerekli")
            return 0
        rules, goals, checked = audit(base_ref=args.base_ref)
        print(f"STELLNEXT AUDIT PASS · {len(rules)} kural · {len(goals)} hedef")
        print("Baseline:", "kontrol edildi" if checked else "ilk kurulum (STELLNEXT yok)" if checked is False else "çalıştırılmadı")
        for stage in GOAL_FILES.values():
            selected = sorted(gid for gid, g in goals.items() if g["status"] == stage)
            print(f"{stage}: {len(selected)}" + (f" [{', '.join(selected)}]" if args.command == "status" else ""))
        print("Metadata/yapı denetimi; harici kanıt, imza, runtime sağlık ve release onayı doğrulanmadı.")
        return 0
    except (AuditError, OSError, ValueError, TypeError, KeyError, RecursionError, subprocess.CalledProcessError) as exc:
        print(f"STELLNEXT AUDIT FAIL: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
