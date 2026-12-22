#!/usr/bin/env python3
"""
FullSet Catalog Verifier & Special Adder (Zero API Key Required).

Usage:
  Verify entire catalog:
    python3 scripts/verify_catalog.py

  Verify and remove any dead/unembeddable acts:
    python3 scripts/verify_catalog.py --prune

  Verify and add a new special:
    python3 scripts/verify_catalog.py --add "https://www.youtube.com/watch?v=VIDEO_ID" \
      --comedian "Comedian Name" --title "Special Title" \
      --country "US" --language "English" --categories "Full Special,Clean"
"""
import argparse
import concurrent.futures
import json
import os
import re
import sys
import urllib.request
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_CATALOG = os.path.join(ROOT, "data", "catalog.json")
WEB_CATALOG = os.path.join(ROOT, "web", "data", "catalog.json")
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
    "Accept-Language": "en-US,en;q=0.9",
}
REQUIRED_FIELDS = ("id", "comedian", "title", "channel", "lengthSeconds", "country", "language", "categories", "thumbnail")


def extract_video_id(value: str) -> str:
    value = value.strip()
    if re.fullmatch(r"[A-Za-z0-9_-]{11}", value):
        return value
    m = re.search(r"(?:v=|youtu\.be/|embed/)([A-Za-z0-9_-]{11})", value)
    if not m:
        raise ValueError(f"Could not extract an 11-character YouTube video ID from: {value}")
    return m.group(1)


def check_youtube_act(vid: str) -> dict:
    result = {"id": vid, "ok": False, "reason": "", "oembed": None, "durationSeconds": None}
    # 1. oEmbed check: 200 iff online & embeddable
    try:
        req = urllib.request.Request(
            f"https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v={vid}&format=json",
            headers=HEADERS,
        )
        with urllib.request.urlopen(req, timeout=12) as resp:
            if resp.status != 200:
                result["reason"] = f"oEmbed HTTP {resp.status}"
                return result
            result["oembed"] = json.loads(resp.read().decode("utf-8"))
    except Exception as exc:
        result["reason"] = f"oEmbed failed (offline or embedding disabled): {exc}"
        return result

    # 2. /embed/ playability & exact duration check
    try:
        req2 = urllib.request.Request(
            f"https://www.youtube.com/embed/{vid}",
            headers={**HEADERS, "Referer": "https://manish137.github.io/"},
        )
        with urllib.request.urlopen(req2, timeout=12) as resp2:
            ehtml = resp2.read().decode("utf-8", errors="ignore")
    except Exception as exc:
        result["reason"] = f"embed check failed: {exc}"
        return result

    for bad in ('"status":"ERROR"', '"status":"UNPLAYABLE"', '"status":"LOGIN_REQUIRED"'):
        if bad in ehtml or bad.replace('"', '\\"') in ehtml:
            result["reason"] = f"embed reports {bad}"
            return result

    m_dur = re.search(r'videoDurationSeconds\\?":\s*\\?"?(\d+)', ehtml)
    if m_dur:
        dur = int(m_dur.group(1))
        result["durationSeconds"] = dur
        if not (600 <= dur <= 4200):
            result["reason"] = f"duration {dur}s outside 10–70 min (600–4200s) rule"
            return result

    # 3. Thumbnail check
    thumb = f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
    try:
        treq = urllib.request.Request(thumb, method="HEAD", headers=HEADERS)
        with urllib.request.urlopen(treq, timeout=8) as tresp:
            if tresp.status != 200:
                result["reason"] = f"thumbnail HTTP {tresp.status}"
                return result
    except Exception as exc:
        result["reason"] = f"thumbnail failed: {exc}"
        return result

    result["ok"] = True
    result["thumbnail"] = thumb
    return result


def sync_web_copy(catalog_path: str, payload: dict):
    os.makedirs(os.path.dirname(catalog_path), exist_ok=True)
    with open(catalog_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2, ensure_ascii=False)
    if os.path.abspath(catalog_path) == os.path.abspath(DEFAULT_CATALOG):
        os.makedirs(os.path.dirname(WEB_CATALOG), exist_ok=True)
        with open(WEB_CATALOG, "w", encoding="utf-8") as f:
            json.dump(payload, f, indent=2, ensure_ascii=False)


def main():
    parser = argparse.ArgumentParser(description="Verify or add stand-up acts in FullSet catalog.json")
    parser.add_argument("--catalog", default=DEFAULT_CATALOG, help="Path to catalog.json")
    parser.add_argument("--prune", action="store_true", help="Remove any broken/unembeddable entries and save")
    parser.add_argument("--add", help="YouTube URL or 11-char ID of a new special to verify and add")
    parser.add_argument("--comedian", help="Comedian name (required with --add)")
    parser.add_argument("--title", help="Clean special title (optional with --add; defaults to YouTube title)")
    parser.add_argument("--country", default="US", help="Country (US, UK, India, Canada, Australia, etc.)")
    parser.add_argument("--language", default="English", help="Language (English, Hindi, etc.)")
    parser.add_argument("--categories", default="Full Special,Observational", help="Comma-separated category tags")
    parser.add_argument("--workers", type=int, default=16, help="Concurrent HTTP workers")
    args = parser.parse_args()

    with open(args.catalog, "r", encoding="utf-8") as f:
        payload = json.load(f)
    acts = payload.get("acts", [])

    if args.add:
        if not args.comedian:
            parser.error("--comedian is required when using --add")
        vid = extract_video_id(args.add)
        if any(a["id"] == vid for a in acts):
            print(f"Act {vid} already exists in catalog.")
            return 0
        print(f"Verifying {vid}...")
        res = check_youtube_act(vid)
        if not res["ok"]:
            print(f"REJECTED {vid}: {res['reason']}", file=sys.stderr)
            return 1
        oe = res["oembed"]
        dur = res["durationSeconds"] or 1800
        new_act = {
            "id": vid,
            "comedian": args.comedian.strip(),
            "title": (args.title or oe["title"]).strip(),
            "fullTitle": oe["title"].strip(),
            "channel": oe["author_name"].strip(),
            "channelUrl": oe["author_url"].strip(),
            "lengthSeconds": dur,
            "lengthMinutes": round(dur / 60),
            "lengthLabel": f"{round(dur / 60)} min",
            "country": args.country.strip(),
            "language": args.language.strip(),
            "categories": [c.strip() for c in args.categories.split(",") if c.strip()][:3],
            "thumbnail": res["thumbnail"],
            "views": 0,
            "publishedText": "Recently added",
            "isNew": True,
            "verifiedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        }
        acts.insert(0, new_act)
        payload["acts"] = acts
        payload["count"] = len(acts)
        payload["generatedAt"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        sync_web_copy(args.catalog, payload)
        print(f"ADDED: {new_act['comedian']} — {new_act['title']} ({new_act['lengthLabel']}, {new_act['channel']})")
        return 0

    # Full verification pass
    print(f"Verifying {len(acts)} acts in {args.catalog}...")
    failures = []
    schema_errors = []
    seen_ids = set()
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    for act in acts:
        if act.get("id") in seen_ids:
            schema_errors.append((act.get("id"), "duplicate ID"))
        seen_ids.add(act.get("id"))
        missing = [k for k in REQUIRED_FIELDS if not act.get(k)]
        if missing:
            schema_errors.append((act.get("id"), f"missing fields: {missing}"))
        sec = act.get("lengthSeconds", 0)
        if not (600 <= sec <= 4200):
            schema_errors.append((act.get("id"), f"lengthSeconds {sec} outside 600–4200"))

    with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as ex:
        results = list(ex.map(lambda a: (a, check_youtube_act(a["id"])), acts))

    good_acts = []
    for act, res in results:
        if res["ok"]:
            act["verifiedAt"] = now_iso
            if res["durationSeconds"]:
                act["lengthSeconds"] = res["durationSeconds"]
                act["lengthMinutes"] = round(res["durationSeconds"] / 60)
                act["lengthLabel"] = f"{act['lengthMinutes']} min"
            good_acts.append(act)
        else:
            failures.append((act["id"], act["comedian"], act["title"], res["reason"]))

    print(f"\nVerification Summary:")
    print(f"  Passed online/embeddable/10-70m/thumb: {len(good_acts)} / {len(acts)}")
    print(f"  Failed live check:                     {len(failures)}")
    print(f"  Schema warnings:                       {len(schema_errors)}")

    for fid, com, ttl, reason in failures:
        print(f"  [FAIL] {fid} | {com} — {ttl}: {reason}")
    for sid, err in schema_errors:
        print(f"  [SCHEMA] {sid}: {err}")

    if args.prune and failures:
        payload["acts"] = good_acts
        payload["count"] = len(good_acts)
        payload["generatedAt"] = now_iso
        sync_web_copy(args.catalog, payload)
        print(f"Pruned {len(failures)} failed acts; saved {len(good_acts)} verified acts.")
    elif not failures and not schema_errors:
        payload["generatedAt"] = now_iso
        sync_web_copy(args.catalog, payload)
        print("ALL ACTS 100% VERIFIED!")

    return 0 if (not failures and not schema_errors) else 1


if __name__ == "__main__":
    sys.exit(main())
