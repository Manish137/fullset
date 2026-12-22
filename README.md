# FullSet — Free Official Stand-Up Comedy App (Web PWA + Android APK)

Watch or listen to **256 verified, full-length (10–70 min) stand-up comedy specials** from the world's top comedians across the **US, India, UK, Canada, Australia, and South Africa** — 100% free, 100% legal, zero subscriptions, zero short clips.

---

## What Was Built

1. **Verified Official Catalog (`data/catalog.json` — 256 Acts, 111 Comedians)**
   - Every act is sourced strictly from **official comedy networks and comedian channels**: Dry Bar Comedy, Comedy Central Stand-Up, 800 Pound Gorilla Media, Don't Tell Comedy, Netflix Is A Joke, Comedy Dynamics, Just For Laughs, BBC Comedy Greats, Live at the Apollo, plus official comedian channels including Zakir Khan, Kenny Sebastian, Rahul Subramanian, Biswa Kalyan Rath, Aakash Gupta, Anubhav Singh Bassi, Abhishek Upmanyu, Kanan Gill, Vir Das, Ali Siddiq, Shane Gillis, Sam Morril, Mark Normand, Joe List, Josh Johnson, Sarah Millican, Michael McIntyre, Russell Howard, Jimmy Carr, Trevor Noah, Russell Peters, and more.
   - Every single entry is programmatically verified to be **online, embeddable, 10–70 minutes long**, and have a working thumbnail.
   - Streams exclusively through the **official YouTube IFrame Player API** — no downloading, ripping, or re-hosting.

2. **Mobile-First Web App & Offline PWA (`web/`)**
   - **Home**: *Tonight's Pick* hero (with Shuffle), *"How much time do you have?"* picker (`15 / 30 / 45 / 60+ min`), *Resume Watching*, *Trending*, *New on the Stage*, *By Comedian*, *Around the World* (`US / India / UK / Canada / Australia / South Africa`), *Hindi & Hinglish*, *English Headliners*, and *Clean Comedy*.
   - **Explore & Search**: Instant search by comedian, title, channel, or tag + combinable filters for length, country, language, category, and sort order.
   - **Watch Mode & Listen Mode**: Switch seamlessly between full video and an audio-first Listen Mode (large `-15s / Play-Pause / +30s` controls, scrubber, playback speed `0.75×–1.5×`, OLED Night Dimmer, and Keep Screen Awake) without losing your timestamp.
   - **Personal Library (On-Device)**: Automatic resume where you left off, My List favorites, and Watch History saved privately in `localStorage` (no account needed).
   - **Sleep Timer**: `10 / 15 / 30 / 45 / 60 min` or *End of current act* — automatically pauses playback and releases Keep Screen Awake when done.
   - **Offline App Shell**: Service Worker caches the app UI and catalog so FullSet launches instantly on a Pixel phone.

3. **Signed Android APK (`android/`)**
   - Native Android WebView wrapper (`com.fullset.comedy`) bundling the full offline shell and catalog via `WebViewAssetLoader` (`https://appassets.androidplatform.net`) for instant startup and proper YouTube embed origin handling.
   - Fullscreen YouTube video support (auto-rotates to landscape), Pixel back-gesture handling, and a native `FLAG_KEEP_SCREEN_ON` bridge for Listen Mode.

4. **Easy Catalog Maintenance (`scripts/`)**
   - `python3 scripts/verify_catalog.py` — Checks all 256 acts live (no API key needed); `--prune` removes broken links; `--add <youtube_url> --comedian "..."` verifies and adds a new special in one command.
   - `python3 scripts/update_catalog_youtube_api.py` — Optional auto-updater using a free YouTube Data API v3 key (`YOUTUBE_API_KEY`).

---

## Known Limits (Handled Honestly)

- **Screen-Off Audio on Android / Mobile Browsers**: Because FullSet uses the **official YouTube embedded player** legally (no stream ripping), **YouTube stops audio playback when you manually lock your phone screen** or switch away from the app.
  - **What works**: Full video in Watch Mode, full audio-first controls in Listen Mode while the screen stays on, and **Keep Screen Awake + Dim Screen (OLED) + Sleep Timer** — which dims your Pixel's OLED display near-black for bedside/desk listening, keeps YouTube playing uninterrupted, and pauses playback + lets the screen turn off automatically when the sleep timer finishes.
  - **What doesn't work**: True locked-screen background playback while the phone is in your pocket (this is enforced by YouTube's official embed policy and requires YouTube Premium inside the official YouTube app).
- **Offline Streaming**: Browsing, searching, and viewing your lists work offline via the cached PWA shell, but streaming the stand-up video/audio itself requires an internet connection.
- **Regional / Channel Changes**: Occasionally a comedian or network sets an older special to private or disables embedding; run `python3 scripts/verify_catalog.py --prune` anytime to keep the catalog 100% healthy.
