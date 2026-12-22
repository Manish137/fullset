#!/usr/bin/env python3
"""
FullSet Optional Auto-Updater using a FREE YouTube Data API v3 Key.

Zero paid tiers required: Google's YouTube Data API v3 includes 10,000 free quota
units/day, which is more than enough to refresh official comedy channels weekly.

Usage:
  export YOUTUBE_API_KEY="your-free-api-key"
  python3 scripts/update_catalog_youtube_api.py --max-per-channel 5
"""
import argparse
import json
import os
import re
import sys
import urllib.parse
import urllib.request
from datetime import datetime, timezone

from verify_catalog import DEFAULT_CATALOG, check_youtube_act, sync_web_copy

# Official channel handles to monitor for newly released full stand-up acts
TRACKED_CHANNELS = [
    {"handle": "@DryBarComedy", "country": "US", "language": "English", "tags": ["Clean", "Full Special"]},
    {"handle": "@DontTellComedy", "country": "US", "language": "English", "tags": ["Club Set", "Observational"]},
    {"handle": "@800pgm", "country": "US", "language": "English", "tags": ["Full Special"]},
    {"handle": "@standup", "country": "US", "language": "English", "tags": ["Club Set", "Observational"]},
    {"handle": "@LiveAtTheApollo", "country": "UK", "language": "English", "tags": ["British", "Club Set"]},
    {"handle": "@ZakirKhan", "comedian": "Zakir Khan", "country": "India", "language": "Hindi", "tags": ["Storytelling", "Cultural"]},
    {"handle": "@KennySebastian", "comedian": "Kenny Sebastian", "country": "India", "language": "English", "tags": ["Clean", "Observational"]},
    {"handle": "@RahulSubramanian", "comedian": "Rahul Subramanian", "country": "India", "language": "English", "tags": ["Observational", "Crowd Work"]},
    {"handle": "@AakashGupta", "comedian": "Aakash Gupta", "country": "India", "language": "Hindi", "tags": ["Storytelling", "Family"]},
    {"handle": "@AnubhavSinghBassi", "comedian": "Anubhav Singh Bassi", "country": "India", "language": "Hindi", "tags": ["Storytelling", "Cultural"]},
    {"handle": "@aupmanyu", "comedian": "Abhishek Upmanyu", "country": "India", "language": "Hindi", "tags": ["Observational", "Family"]},
    {"handle": "@yokalyanyo", "comedian": "Biswa Kalyan Rath", "country": "India", "language": "Hindi", "tags": ["Observational", "Cultural"]},
    {"handle": "@AliSiddiqComedy", "comedian": "Ali Siddiq", "country": "US", "language": "English", "tags": ["Full Special", "Storytelling"]},
    {"handle": "@JoshJohnsonComedy", "comedian": "Josh Johnson", "country": "US", "language": "English", "tags": ["Storytelling", "Observational"]},
]

EXCLUDE_RE = re.compile(r"(podcast|trailer|teaser|promo|interview|sketch|prank|best of|compilation|episode \d+|ep\. \d+)", re.I)


def yt_api_get(endpoint: str, params: dict, api_key: str) -> dict:
    params = {**params, "key": api_key}
    url = f"https://www.googleapis.com/youtube/v3/{endpoint}?{urllib.parse.urlencode(params)}"
    with urllib.request.urlopen(url, timeout=15) as resp:
        return json.loads(resp.read().decode("utf-8"))


def parse_iso8601_duration(iso: str) -> int:
    m = re.match(r"PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?", iso or "")
    if not m:
        return 0
    return int(m.group(1) or 0) * 3600 + int(m.group(2) or 0) * 60 + int(m.group(3) or 0)


def main():
    parser = argparse.ArgumentParser(description="Auto-update FullSet catalog using a free YouTube Data API v3 key")
    parser.add_argument("--catalog", default=DEFAULT_CATALOG)
    parser.add_argument("--max-per-channel", type=int, default=5)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    api_key = os.environ.get("YOUTUBE_API_KEY", "").strip()
    if not api_key:
        print("Set YOUTUBE_API_KEY (free YouTube Data API v3 key) before running.", file=sys.stderr)
        print("Tip: You can add specials without any API key using scripts/verify_catalog.py --add", file=sys.stderr)
        return 1

    with open(args.catalog, "r", encoding="utf-8") as f:
        payload = json.load(f)
    acts = payload.get("acts", [])
    existing_ids = {a["id"] for a in acts}
    added = []

    for ch in TRACKED_CHANNELS:
        try:
            ch_data = yt_api_get("channels", {"part": "contentDetails,snippet", "forHandle": ch["handle"]}, api_key)
            items = ch_data.get("items", [])
            if not items:
                continue
            uploads_pl = items[0]["contentDetails"]["relatedPlaylists"]["uploads"]
            channel_title = items[0]["snippet"]["title"]

            pl_data = yt_api_get("playlistItems", {"part": "contentDetails", "playlistId": uploads_pl, "maxResults": 15}, api_key)
            vids = [it["contentDetails"]["videoId"] for it in pl_data.get("items", []) if it["contentDetails"]["videoId"] not in existing_ids]
            if not vids:
                continue

            v_data = yt_api_get("videos", {"part": "snippet,contentDetails,status,statistics", "id": ",".join(vids)}, api_key)
            picked = 0
            for v in v_data.get("items", []):
                if picked >= args.max_per_channel:
                    break
                vid = v["id"]
                status = v.get("status", {})
                if not status.get("embeddable") or status.get("privacyStatus") != "public":
                    continue
                dur = parse_iso8601_duration(v["contentDetails"].get("duration", ""))
                if not (600 <= dur <= 4200):
                    continue
                title = v["snippet"]["title"].strip()
                if EXCLUDE_RE.search(title):
                    continue
                check = check_youtube_act(vid)
                if not check["ok"]:
                    continue

                comedian = ch.get("comedian") or title.split("|")[0].split("-")[0].strip()
                act = {
                    "id": vid,
                    "comedian": comedian,
                    "title": title,
                    "fullTitle": title,
                    "channel": channel_title,
                    "channelUrl": f"https://www.youtube.com/{ch['handle']}",
                    "lengthSeconds": dur,
                    "lengthMinutes": round(dur / 60),
                    "lengthLabel": f"{round(dur / 60)} min",
                    "country": ch["country"],
                    "language": ch["language"],
                    "categories": list(ch["tags"])[:3],
                    "thumbnail": f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg",
                    "views": int(v.get("statistics", {}).get("viewCount", 0)),
                    "publishedText": "New",
                    "isNew": True,
                    "verifiedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                }
                added.append(act)
                existing_ids.add(vid)
                picked += 1
                print(f"  [+] {act['comedian']} — {act['title']} ({act['lengthLabel']})")
        except Exception as exc:
            print(f"  [!] Skipped {ch['handle']}: {exc}", file=sys.stderr)

    print(f"Discovered {len(added)} new verified acts.")
    if added and not args.dry_run:
        payload["acts"] = added + acts
        payload["count"] = len(payload["acts"])
        payload["generatedAt"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        sync_web_copy(args.catalog, payload)
        print(f"Updated {args.catalog} (total: {payload['count']} acts).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
