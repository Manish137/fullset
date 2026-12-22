#!/usr/bin/env python3
"""
FullSet — Official Stand-Up Comedy Catalog Discovery & Strict Verification Script.
Crawls ONLY official comedy network & official comedian YouTube channels,
filters strictly for genuine stand-up acts (10–70 min, zero clips/podcasts/sketches),
and verifies every video is online, embeddable, and has a working thumbnail.
"""
import concurrent.futures
import json
import os
import re
import urllib.request
from datetime import datetime, timezone

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Accept-Language": "en-US,en;q=0.9",
}

# (handle, default_comedian_or_None, country, language, default_tags, max_pick, paths)
OFFICIAL_CHANNELS = [
    # === US OFFICIAL COMEDY NETWORKS ===
    ("@DryBarComedy", None, "US", "English", ["Clean", "Full Special"], 24, ["videos", "search?query=Full+Special"]),
    ("@DontTellComedy", None, "US", "English", ["Club Set", "Observational"], 20, ["videos"]),
    ("@800pgm", None, "US", "English", ["Full Special"], 20, ["videos", "search?query=Full+Special"]),
    ("@standup", None, "US", "English", ["Stand-Up", "Club Set"], 16, ["videos", "search?query=Full+Special"]),
    ("@ComedyDynamics", None, "US", "English", ["Full Special"], 10, ["search?query=Full+Special"]),
    ("@NetflixIsAJoke", None, "US", "English", ["Stand-Up"], 8, ["search?query=Full+Set"]),
    ("@JustForLaughs", None, "Canada", "English", ["Festival Set", "Observational"], 8, ["search?query=Full+Special"]),

    # === US OFFICIAL COMEDIAN CHANNELS ===
    ("@AliSiddiqComedy", "Ali Siddiq", "US", "English", ["Full Special", "Storytelling"], 6, ["videos"]),
    ("@GillyandKeeves", "Shane Gillis", "US", "English", ["Full Special", "Observational"], 2, ["search?query=Live+in+Austin"]),
    ("@sammorril", "Sam Morril", "US", "English", ["Full Special", "Dark", "Club Set"], 4, ["videos"]),
    ("@marknormand", "Mark Normand", "US", "English", ["Full Special", "Observational", "Dark"], 4, ["videos"]),
    ("@joelistcomedy", "Joe List", "US", "English", ["Full Special", "Observational"], 5, ["videos"]),
    ("@JoshJohnsonComedy", "Josh Johnson", "US", "English", ["Storytelling", "Observational"], 8, ["videos"]),
    ("@StavvyBaby", "Stavros Halkias", "US", "English", ["Full Special", "Crowd Work"], 3, ["videos"]),
    ("@arishaffir", "Ari Shaffir", "US", "English", ["Full Special", "Dark", "Storytelling"], 3, ["videos"]),
    ("@GeoffreyAsmus", "Geoffrey Asmus", "US", "English", ["Full Special", "Club Set"], 4, ["videos"]),
    ("@GianmarcoSoresi", "Gianmarco Soresi", "US", "English", ["Club Set", "Observational"], 4, ["videos"]),
    ("@DanSoder", "Dan Soder", "US", "English", ["Full Special", "Observational"], 3, ["videos"]),
    ("@NimeshPatel", "Nimesh Patel", "US", "English", ["Full Special", "Cultural"], 3, ["videos"]),
    ("@MattRifeComedy", "Matt Rife", "US", "English", ["Full Special", "Crowd Work"], 3, ["videos"]),
    ("@JoeDeRosa", "Joe DeRosa", "US", "English", ["Full Special", "Club Set"], 3, ["videos"]),
    ("@DustySlay", "Dusty Slay", "US", "English", ["Full Special", "Clean"], 3, ["videos"]),
    ("@TaylorTomlinson", "Taylor Tomlinson", "US", "English", ["Relationship", "Observational"], 3, ["videos"]),

    # === UK OFFICIAL CHANNELS & COMEDIANS ===
    ("@LiveAtTheApollo", None, "UK", "English", ["British", "Club Set"], 14, ["videos"]),
    ("@BBCComedyGreats", None, "UK", "English", ["British", "Observational"], 8, ["search?query=Live+at+the+Apollo"]),
    ("@UniversalComedy", None, "UK", "English", ["British", "Full Special"], 8, ["search?query=Stand+Up"]),
    ("@SarahMillican", "Sarah Millican", "UK", "English", ["British", "Observational", "Relationship"], 5, ["videos"]),
    ("@RussellHoward", "Russell Howard", "UK", "English", ["British", "Full Special", "Observational"], 4, ["search?query=Full+Special", "videos"]),
    ("@MichaelMcIntyre", "Michael McIntyre", "UK", "English", ["British", "Clean", "Family"], 5, ["videos"]),
    ("@JimmyCarr", "Jimmy Carr", "UK", "English", ["British", "Dark", "One-Liners"], 4, ["search?query=Stand+Up"]),
    ("@MoGilligan", "Mo Gilligan", "UK", "English", ["British", "Cultural", "Observational"], 4, ["videos"]),
    ("@JackWhitehall", "Jack Whitehall", "UK", "English", ["British", "Storytelling"], 3, ["videos"]),
    ("@RickyGervais", "Ricky Gervais", "UK", "English", ["British", "Dark"], 3, ["videos"]),

    # === INDIA OFFICIAL COMEDIAN & NETWORK CHANNELS ===
    ("@ZakirKhan", "Zakir Khan", "India", "Hindi", ["Storytelling", "Relationship", "Cultural"], 7, ["videos"]),
    ("@KennySebastian", "Kenny Sebastian", "India", "English", ["Clean", "Musical", "Observational"], 6, ["search?query=Stand+Up+Comedy", "videos"]),
    ("@RahulSubramanian", "Rahul Subramanian", "India", "English", ["Observational", "Crowd Work"], 6, ["videos"]),
    ("@yokalyanyo", "Biswa Kalyan Rath", "India", "Hindi", ["Observational", "Cultural"], 6, ["videos"]),
    ("@AakashGupta", "Aakash Gupta", "India", "Hindi", ["Storytelling", "Observational", "Family"], 7, ["videos"]),
    ("@AnubhavSinghBassi", "Anubhav Singh Bassi", "India", "Hindi", ["Storytelling", "Cultural"], 6, ["videos"]),
    ("@aupmanyu", "Abhishek Upmanyu", "India", "Hindi", ["Observational", "Family"], 7, ["videos"]),
    ("@kanan_gill", "Kanan Gill", "India", "English", ["Observational", "Storytelling"], 5, ["videos"]),
    ("@virdas", "Vir Das", "India", "English", ["Cultural", "Political", "Full Special"], 5, ["videos"]),
    ("@KaruneshTalwar", "Karunesh Talwar", "India", "Hindi", ["Observational", "Cultural"], 5, ["videos"]),
    ("@TandonAmit", "Amit Tandon", "India", "Hindi", ["Clean", "Family", "Relationship"], 6, ["videos"]),
    ("@gauravgupta6685", "Gaurav Gupta", "India", "Hindi", ["Family", "Clean", "Cultural"], 6, ["videos"]),
    ("@GauravKapoor", "Gaurav Kapoor", "India", "Hindi", ["Storytelling", "Family"], 5, ["videos"]),
    ("@HarshGujral", "Harsh Gujral", "India", "Hindi", ["Crowd Work", "Cultural"], 5, ["videos"]),
    ("@VipulGoyal", "Vipul Goyal", "India", "Hindi", ["Observational", "Cultural"], 5, ["videos"]),
    ("@SamayRainaOfficial", "Samay Raina", "India", "Hindi", ["Dark", "Crowd Work"], 4, ["search?query=Stand+Up"]),
    ("@RaviGuptaComedy", "Ravi Gupta", "India", "Hindi", ["Observational", "Cultural"], 5, ["videos"]),
    ("@ManikMahna", "Manik Mahna", "India", "Hindi", ["Storytelling", "Observational"], 4, ["videos"]),
    ("@uroojashfaq9701", "Urooj Ashfaq", "India", "English", ["Observational", "Relationship"], 4, ["videos"]),
    ("@PrashastiSinghStandup", "Prashasti Singh", "India", "Hindi", ["Storytelling", "Relationship"], 4, ["videos"]),
    ("@AtulKhatriComedian", "Atul Khatri", "India", "English", ["Clean", "Family"], 4, ["videos"]),
    ("@ShreejaChaturvedi", "Shreeja Chaturvedi", "India", "Hindi", ["Observational", "Clean"], 4, ["videos"]),
    ("@MadhurVirli", "Madhur Virli", "India", "Hindi", ["Storytelling", "Dark"], 4, ["videos"]),

    # === AUSTRALIA / CANADA / SOUTH AFRICA ===
    ("@TheMelbComedyFest", None, "Australia", "English", ["Festival Set", "Observational"], 8, ["videos"]),
    ("@RandyFeltface", "Randy Feltface", "Australia", "English", ["Full Special", "Absurdist"], 4, ["videos"]),
    ("@LukeKidgell", "Luke Kidgell", "Australia", "English", ["Full Special", "Crowd Work"], 4, ["videos"]),
    ("@RussellPeters", "Russell Peters", "Canada", "English", ["Cultural", "Crowd Work"], 5, ["videos"]),
    ("@TrevorNoah", "Trevor Noah", "South Africa", "English", ["Cultural", "Observational"], 5, ["videos"]),
]

# Strictly exclude non-stand-up content (podcasts, sketches, panel shows, compilations, promos)
EXCLUDE_PATTERNS = re.compile(
    r"(podcast|ep\.?\s*\d+|episode\s*\d+|trailer|teaser|promo|behind the scenes|"
    r"interview|q&a|q\s*&\s*a|vlog|reaction|reacts|livestream|live stream|chess|"
    r"sketch|sketches|web series|short film|music video|unboxing|gameplay|gaming|"
    r"compilation|best of\b|top moments|best moments|iconic.*moments|funniest moments|"
    r"roast battle|talk show|late night|monologue|panel show|game show|quiz|prank|"
    r"announcement|tour dates|tickets|bloopers|deleted scenes|deleted moments|bonus stuff|"
    r"full episode|s\d+e\d+|season \d+|with guests|got latent|latent|conversation|debate|"
    r"breakdown|explains|reviews|documentary|audition|workshop|masterclass|lecture|tedx|"
    r"simple ken|two types of people|we might be drunk|five brilliant things|"
    r"8 out of 10 cats|chappelle's show|key and peele|key & peele|captive audience|"
    r"x oppo|branded|tribute to fan|addresses his beef|kangaroo onesie|would i lie|"
    r"mock the week|taskmaster|have i got news|mash report|gogglebox|big fat quiz|"
    r"the daily show|between the scenes|if i were you|kill tony|bad friends|tuesdays with stories|"
    r"stavvy's world|are you garbage|flagrant|brilliant idiots|soder podcast|regz|"
    r"full album|audio only|ft\.|feat\.|@\w+|reacts to|gets roasted|vs\.|versus|"
    r"supercut|marathon|collection|mashup|highlights|rewind|throwback clip|preview)",
    re.IGNORECASE,
)

def parse_duration(text):
    if not text:
        return None
    parts = text.strip().split(":")
    try:
        nums = [int(p) for p in parts]
    except ValueError:
        return None
    if len(nums) == 2:
        return nums[0] * 60 + nums[1]
    if len(nums) == 3:
        return nums[0] * 3600 + nums[1] * 60 + nums[2]
    return None

def parse_views(views_text):
    if not views_text:
        return 0
    s = views_text.lower().replace("views", "").replace("view", "").replace(",", "").strip()
    m = re.match(r"([\d.]+)\s*([kmb])?", s)
    if not m:
        return 0
    val = float(m.group(1))
    unit = m.group(2)
    if unit == "k":
        val *= 1_000
    elif unit == "m":
        val *= 1_000_000
    elif unit == "b":
        val *= 1_000_000_000
    return int(val)

def extract_videos_from_html(html):
    m = re.search(r"var ytInitialData = (\{.*?\});</script>", html)
    if not m:
        return []
    try:
        data = json.loads(m.group(1))
    except Exception:
        return []

    results = []
    seen = set()

    def walk(obj):
        if isinstance(obj, dict):
            if "lockupViewModel" in obj:
                lv = obj["lockupViewModel"]
                vid = lv.get("contentId")
                if vid and len(vid) == 11 and vid not in seen:
                    meta = lv.get("metadata", {}).get("lockupMetadataViewModel", {})
                    title = meta.get("title", {}).get("content", "")
                    dur_text = ""
                    overlays = lv.get("contentImage", {}).get("thumbnailViewModel", {}).get("overlays", [])
                    for ov in overlays:
                        for b in ov.get("thumbnailBottomOverlayViewModel", {}).get("badges", []):
                            t = b.get("thumbnailBadgeViewModel", {}).get("text", "")
                            if ":" in t:
                                dur_text = t
                    views_text, pub_text = "", ""
                    for row in meta.get("metadata", {}).get("contentMetadataViewModel", {}).get("metadataRows", []):
                        for part in row.get("metadataParts", []):
                            c = part.get("text", {}).get("content", "")
                            if "view" in c.lower():
                                views_text = c
                            elif "ago" in c.lower():
                                pub_text = c
                    sec = parse_duration(dur_text)
                    if vid and title and sec:
                        seen.add(vid)
                        results.append({
                            "id": vid, "title": title.strip(), "durationSeconds": sec,
                            "viewsText": views_text, "publishedText": pub_text,
                        })
            if "videoRenderer" in obj:
                vr = obj["videoRenderer"]
                vid = vr.get("videoId")
                if vid and len(vid) == 11 and vid not in seen:
                    t = vr.get("title", {})
                    title = t.get("simpleText") or "".join(r.get("text", "") for r in t.get("runs", []))
                    dur_text = vr.get("lengthText", {}).get("simpleText", "")
                    views_text = vr.get("viewCountText", {}).get("simpleText", "")
                    pub_text = vr.get("publishedTimeText", {}).get("simpleText", "")
                    sec = parse_duration(dur_text)
                    if vid and title and sec:
                        seen.add(vid)
                        results.append({
                            "id": vid, "title": title.strip(), "durationSeconds": sec,
                            "viewsText": views_text, "publishedText": pub_text,
                        })
            for v in obj.values():
                walk(v)
        elif isinstance(obj, list):
            for x in obj:
                walk(x)

    walk(data)
    return results

def fetch_channel_candidates(entry):
    handle, default_comedian, country, language, default_tags, max_pick, paths = entry
    candidates = []
    seen = set()
    for p in paths:
        url = f"https://www.youtube.com/{handle}/{p}"
        try:
            req = urllib.request.Request(url, headers=HEADERS)
            html = urllib.request.urlopen(req, timeout=15).read().decode("utf-8", errors="ignore")
            for v in extract_videos_from_html(html):
                if v["id"] in seen:
                    continue
                if not (600 <= v["durationSeconds"] <= 4200):
                    continue
                if EXCLUDE_PATTERNS.search(v["title"]):
                    continue
                seen.add(v["id"])
                v.update({
                    "handle": handle,
                    "defaultComedian": default_comedian,
                    "country": country,
                    "language": language,
                    "defaultTags": list(default_tags),
                    "maxPick": max_pick,
                })
                candidates.append(v)
        except Exception:
            pass
    return handle, candidates

def verify_video(cand):
    vid = cand["id"]
    # 1. oEmbed check (confirms online + embeddable + canonical author/title)
    try:
        req = urllib.request.Request(
            f"https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v={vid}&format=json",
            headers=HEADERS,
        )
        with urllib.request.urlopen(req, timeout=12) as resp:
            if resp.status != 200:
                return None
            oe = json.loads(resp.read().decode("utf-8"))
    except Exception:
        return None

    # 2. /embed/ check
    try:
        req2 = urllib.request.Request(
            f"https://www.youtube.com/embed/{vid}",
            headers={**HEADERS, "Referer": "https://manish137.github.io/"},
        )
        with urllib.request.urlopen(req2, timeout=12) as resp2:
            if resp2.status != 200:
                return None
            ehtml = resp2.read().decode("utf-8", errors="ignore")
    except Exception:
        return None

    for bad in ('"status":"ERROR"', '"status":"UNPLAYABLE"', '"status":"LOGIN_REQUIRED"', '\\"status\\":\\"ERROR\\"', '\\"status\\":\\"UNPLAYABLE\\"'):
        if bad in ehtml:
            return None

    m_dur = re.search(r'videoDurationSeconds\\?":\s*\\?"?(\d+)', ehtml)
    dur = int(m_dur.group(1)) if m_dur else cand["durationSeconds"]
    if not (600 <= dur <= 4200):
        return None

    # Re-check canonical title against exclusion rules
    canon = oe.get("title", cand["title"]).strip()
    if EXCLUDE_PATTERNS.search(canon):
        return None

    thumb = f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
    try:
        treq = urllib.request.Request(thumb, method="HEAD", headers=HEADERS)
        with urllib.request.urlopen(treq, timeout=8) as tresp:
            if tresp.status != 200:
                return None
    except Exception:
        return None

    cand["verifiedDurationSeconds"] = dur
    cand["canonicalTitle"] = canon
    cand["channel"] = oe.get("author_name", "").strip()
    cand["channelUrl"] = oe.get("author_url", f"https://www.youtube.com/{cand['handle']}").strip()
    cand["thumbnail"] = thumb
    cand["views"] = parse_views(cand.get("viewsText", ""))
    return cand

NON_NAME_WORDS = {
    "the", "and", "for", "with", "from", "this", "that", "full", "special", "comedy",
    "stand", "live", "minutes", "hour", "show", "set", "club", "tour", "night", "life",
    "love", "my", "our", "your", "how", "why", "what", "when", "who", "dry", "bar",
    "thrift", "store", "treasures", "rabbit", "hole", "woke", "flat", "earthers",
    "whitesplaining", "racism", "thinky", "pain", "please", "offended", "angry",
    "young", "man", "school", "mumbai", "delhi", "india", "british", "american",
    "crowd", "work", "best", "worst", "new", "old", "big", "little", "good", "bad",
    "funny", "clean", "dark", "dirty", "honest", "real", "fake", "secret", "apollo",
    "netflix", "gorilla", "pound", "central", "melbourne", "festival", "gala",
}

def looks_like_person_name(s):
    s = s.strip()
    words = s.split()
    if not (2 <= len(words) <= 3):
        return False
    if len(s) > 30:
        return False
    for w in words:
        clean_w = re.sub(r"[^a-zA-Z'.-]", "", w)
        if not clean_w or not clean_w[0].isupper():
            return False
        if clean_w.lower() in NON_NAME_WORDS:
            return False
    return True

def clean_title_noise(title, comedian=None):
    t = title
    if comedian:
        # Remove leading or trailing comedian name with separators
        t = re.sub(rf"^{re.escape(comedian)}\s*[:\-–—|]\s*", "", t, flags=re.IGNORECASE)
        t = re.sub(rf"\s*[:\-–—|]\s*{re.escape(comedian)}$", "", t, flags=re.IGNORECASE)
        t = re.sub(rf"\s*\|\s*Stand[- ]?Up\s+Comedy\s+by\s+{re.escape(comedian)}", "", t, flags=re.IGNORECASE)
        t = re.sub(rf"\s*[-–—|]\s*Stand[- ]?Up\s+Comedy\s+by\s+{re.escape(comedian)}", "", t, flags=re.IGNORECASE)
        t = re.sub(rf"\s+by\s+{re.escape(comedian)}\b", "", t, flags=re.IGNORECASE)
        t = re.sub(rf"\s*\|\s*{re.escape(comedian)}\s*(?=\||$)", "", t, flags=re.IGNORECASE)

    # Strip boilerplate suffix noise
    noise_patterns = [
        r"\s*[\(\[]?\bFULL\s+(STAND[- ]?UP\s+)?(COMEDY\s+)?SPECIAL\b[\)\]]?",
        r"\s*[\(\[]?\bFull\s+Stand[- ]?Up\s+Set\b[\)\]]?",
        r"\s*[\(\[]?\bStand[- ]?Up\s+Comedy\s+Special\b[\)\]]?",
        r"\s*\|\s*Stand[- ]?Up\s+Comedy\b.*$",
        r"\s*[-–—]\s*Stand[- ]?Up\s+Comedy\b.*$",
        r"\s*\|\s*Don'?t\s+Tell\s+Comedy.*$",
        r"\s*\|\s*Dry\s+Bar\s+Comedy.*$",
        r"\s*\|\s*800\s+Pound\s+Gorilla.*$",
        r"\s*\|\s*Comedy\s+Central.*$",
        r"\s*\|\s*Netflix\s+Is\s+A\s+Joke.*$",
        r"\s*\|\s*Only\s+on\s+Netflix.*$",
        r"\s*\|\s*Live\s+at\s+the\s+Apollo.*$",
        r"\s*\(20\d\d\)\s*$",
        r"\s*\|\s*$",
    ]
    for pat in noise_patterns:
        t = re.sub(pat, "", t, flags=re.IGNORECASE)
    t = re.sub(r"\s{2,}", " ", t).strip(" |-–—:")
    return t or title

def parse_network_video(cand):
    title = cand["canonicalTitle"]
    ch = cand["channel"]

    # Don't Tell Comedy: "Set Title | Comedian Name | Stand Up Comedy" or "Comedian Name | Full Special"
    if "Don't Tell" in ch:
        parts = [p.strip() for p in title.split("|") if p.strip()]
        parts = [p for p in parts if not re.match(r"^(stand[- ]?up comedy|don'?t tell comedy|full special|full set)$", p, re.I)]
        if len(parts) >= 2:
            if looks_like_person_name(parts[1]):
                return parts[1], clean_title_noise(parts[0], parts[1])
            if looks_like_person_name(parts[0]):
                return parts[0], clean_title_noise(parts[1], parts[0])
        elif len(parts) == 1 and looks_like_person_name(parts[0]):
            return parts[0], "Secret Club Set"
        return None, title

    # Dry Bar Comedy: "Title - Comedian Name - Full Special" or "Comedian Name: Title"
    if "Dry Bar" in ch:
        stripped = re.sub(r"\s*[-–—|]\s*(FULL\s+)?(Stand[- ]?up\s+)?(Comedy\s+)?Special.*$", "", title, flags=re.I)
        stripped = re.sub(r"\s*[-–—|]\s*Dry\s+Bar\s+Comedy.*$", "", stripped, flags=re.I).strip()
        # Check "Title - Comedian" or "Comedian - Title" or "Comedian: Title"
        if ":" in stripped:
            a, b = [x.strip() for x in stripped.split(":", 1)]
            if looks_like_person_name(a):
                return a, clean_title_noise(b, a)
        parts = [p.strip() for p in re.split(r"\s+[-–—|]\s+", stripped) if p.strip()]
        if len(parts) >= 2:
            if looks_like_person_name(parts[-1]):
                return parts[-1], clean_title_noise(" — ".join(parts[:-1]), parts[-1])
            if looks_like_person_name(parts[0]):
                return parts[0], clean_title_noise(" — ".join(parts[1:]), parts[0])
        return None, title

    # General official networks (800 Pound Gorilla, Comedy Central Stand-Up, Live at the Apollo, Comedy Dynamics, JFL, Melbourne)
    # Handle "30 Minutes of Marc Maron"
    m_mins = re.search(r"\b\d+\s+Minutes\s+of\s+([A-Z][a-zA-Z'.]+(?:\s+[A-Z][a-zA-Z'.]+){1,2})", title)
    if m_mins and looks_like_person_name(m_mins.group(1)):
        c = m_mins.group(1)
        return c, clean_title_noise(title, c)

    cleaned = re.sub(r"\s*[\(\[]?(Full\s+(Stand[- ]?Up\s+)?(Comedy\s+)?Special|Full\s+Set|Live\s+at\s+the\s+Apollo|800\s+Pound\s+Gorilla|Comedy\s+Central|Netflix\s+Is\s+A\s+Joke|Just\s+For\s+Laughs)[\)\]]?", "", title, flags=re.I).strip(" |-–—:")
    for sep in [r"\s*\|\s*", r"\s*:\s+", r"\s+[-–—]\s+"]:
        parts = [p.strip() for p in re.split(sep, cleaned) if p.strip()]
        if len(parts) >= 2:
            if looks_like_person_name(parts[0]):
                return parts[0], clean_title_noise(" — ".join(parts[1:]), parts[0])
            if looks_like_person_name(parts[-1]):
                return parts[-1], clean_title_noise(" — ".join(parts[:-1]), parts[-1])
    return None, title

def infer_language(cand, title):
    lang = cand["language"]
    if cand["country"] == "India":
        hindi_cues = re.compile(
            r"[\u0900-\u097F]|\b(bhai|yaar|shaadi|dilli|delhi|mumbai|papa|mummy|bhabhi|chacha|rishta|desh|dost|"
            r"pyaar|mohabbat|dil|zindagi|kya|hai|hum|tum|main|mera|meri|tera|log|ghar|baap|beta|ladki|ladka|"
            r"hostel|college|baat|samajh|sakht|kaksha|tathastu|haq|bassi|waxing|cheating|excuse me brother|"
            r"chote|bhaiyya|aunty|uncle|baba|banaras|kanpur|lucknow|jaipur|bhopal|indore|gwalior|patna|"
            r"hindi|hinglish|desi|bharat|hindustan|sharma|gupta|shukla|mishra|agarwal|baniya|punjabi|marwari|"
            r"sarojini|tihar|sukha puri|mannpasand|roommate|behen|chote)\b",
            re.IGNORECASE,
        )
        if hindi_cues.search(title):
            return "Hindi"
    return lang

def infer_tags(cand, title, dur):
    tags = list(cand["defaultTags"])
    tl = title.lower()
    if dur >= 2400 and "Full Special" not in tags:
        tags.insert(0, "Full Special")
    elif dur < 1500 and "Club Set" not in tags and "Full Special" not in tags:
        tags.append("Club Set")
    if any(k in tl for k in ["crowd work", "crowdwork", "heckler", "audience", "front row"]):
        if "Crowd Work" not in tags:
            tags.append("Crowd Work")
    if any(k in tl for k in ["marriage", "wife", "husband", "dating", "girlfriend", "boyfriend", "love", "divorce", "shaadi", "breakup", "wedding"]):
        if "Relationship" not in tags:
            tags.append("Relationship")
    if any(k in tl for k in ["mom", "dad", "parent", "family", "kids", "children", "papa", "mummy", "brother", "sister"]):
        if "Family" not in tags:
            tags.append("Family")
    if any(k in tl for k in ["clean", "dry bar", "wholesome"]):
        if "Clean" not in tags:
            tags.append("Clean")
    if any(k in tl for k in ["story", "stories", "tales", "growing up", "childhood", "college", "hostel", "school"]):
        if "Storytelling" not in tags:
            tags.append("Storytelling")
    if any(k in tl for k in ["music", "guitar", "piano", "song"]):
        if "Musical" not in tags:
            tags.append("Musical")
    out = []
    for t in tags:
        if t not in out and t != "Stand-Up":
            out.append(t)
    return (out or ["Observational"])[:3]

def is_recent(pub_text):
    if not pub_text:
        return False
    pt = pub_text.lower()
    if any(u in pt for u in ["day", "week", "hour", "month"]):
        m = re.search(r"(\d+)\s+month", pt)
        if m and int(m.group(1)) > 9:
            return False
        return True
    return False

def main():
    print(f"Crawling {len(OFFICIAL_CHANNELS)} verified official comedy channels...")
    all_candidates = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as ex:
        futs = [ex.submit(fetch_channel_candidates, ch) for ch in OFFICIAL_CHANNELS]
        for fut in concurrent.futures.as_completed(futs):
            handle, cands = fut.result()
            if cands:
                cands.sort(key=lambda c: parse_views(c.get("viewsText", "")), reverse=True)
                pick = cands[: cands[0]["maxPick"] + 8]
                all_candidates.extend(pick)
                print(f"  {handle:26} -> {len(cands):2d} candidates (taking {len(pick)})")

    unique = {}
    for c in all_candidates:
        if c["id"] not in unique:
            unique[c["id"]] = c
    cand_list = list(unique.values())
    print(f"\nVerifying {len(cand_list)} unique candidates (oEmbed + /embed/ + duration + thumbnail)...")

    verified = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=16) as ex:
        for res in ex.map(verify_video, cand_list):
            if res:
                verified.append(res)

    print(f"Verified embeddable 10–70 min videos: {len(verified)}")

    catalog = []
    per_channel = {}
    seen_title_key = set()
    verified.sort(key=lambda x: x["views"], reverse=True)

    for v in verified:
        handle = v["handle"]
        if per_channel.get(handle, 0) >= v["maxPick"]:
            continue

        if v["defaultComedian"]:
            comedian = v["defaultComedian"]
            clean_title = clean_title_noise(v["canonicalTitle"], comedian)
        else:
            comedian, clean_title = parse_network_video(v)
            if not comedian:
                continue

        if len(clean_title) < 3:
            clean_title = v["canonicalTitle"]

        # Deduplicate near-identical title+comedian
        tkey = (comedian.lower(), re.sub(r"[^a-z0-9]", "", clean_title.lower())[:28])
        if tkey in seen_title_key:
            continue
        seen_title_key.add(tkey)

        dur = v["verifiedDurationSeconds"]
        lang = infer_language(v, v["canonicalTitle"])
        tags = infer_tags(v, v["canonicalTitle"], dur)

        catalog.append({
            "id": v["id"],
            "comedian": comedian,
            "title": clean_title,
            "fullTitle": v["canonicalTitle"],
            "channel": v["channel"],
            "channelUrl": v["channelUrl"],
            "lengthSeconds": dur,
            "lengthMinutes": round(dur / 60),
            "lengthLabel": f"{round(dur / 60)} min",
            "country": v["country"],
            "language": lang,
            "categories": tags,
            "thumbnail": v["thumbnail"],
            "views": v["views"],
            "publishedText": v.get("publishedText", ""),
            "isNew": is_recent(v.get("publishedText", "")),
            "verifiedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        })
        per_channel[handle] = per_channel.get(handle, 0) + 1

    countries, langs = {}, {}
    buckets = {"15": 0, "30": 0, "45": 0, "60+": 0}
    for x in catalog:
        countries[x["country"]] = countries.get(x["country"], 0) + 1
        langs[x["language"]] = langs.get(x["language"], 0) + 1
        m = x["lengthMinutes"]
        if m <= 20: buckets["15"] += 1
        elif m <= 37: buckets["30"] += 1
        elif m <= 52: buckets["45"] += 1
        else: buckets["60+"] += 1

    print(f"\n=== FINAL CLEAN CATALOG: {len(catalog)} ACTS ===")
    print("By country:", countries)
    print("By language:", langs)
    print("By duration bucket:", buckets)
    print("Unique comedians:", len({x["comedian"] for x in catalog}))

    os.makedirs("/home/antigravity/fullset/data", exist_ok=True)
    out_path = "/home/antigravity/fullset/data/catalog.json"
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump({
            "schemaVersion": 1,
            "appName": "FullSet",
            "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "count": len(catalog),
            "acts": catalog,
        }, f, indent=2, ensure_ascii=False)
    print(f"Saved {out_path}")

if __name__ == "__main__":
    main()
