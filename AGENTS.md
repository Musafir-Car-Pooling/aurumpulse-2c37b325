<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Use the allowlisted market registry and shared pure signal engine for every instrument; this preserves the existing gold strategy while keeping quote precision market-specific.
- Apply weekend closure by instrument, not globally; crypto scans must still pass freshness checks before orders or alerts.
- Persist unattended market scans and deduplicated BUY/SELL alerts through the managed authenticated scan job and its transactional database function; browser polling only reads saved results.
- Persist auto-trading market selection per MT5 link and use the same transactional selected-market queue for scheduled scans and user refreshes; owner updates, queueing and claiming lock the link to prevent disabled markets from being queued or claimed.
- Keep auto-trading controls only in the side menu (not on the home or Connect MT5 screens), independent of signal direction, so users can toggle pairs from any page without cluttering the home screen.
- Report only this EA's open positions via key-authenticated /api/public/mt5/positions (throttled when unchanged) and deliver dashboard close requests once via poll?v=5; keeps storage reads low and never touches manual MT5 trades.
- Serve the current bridge download from its source import rather than a second public copy, and require fresh key-authenticated auto settings before creating pending gold orders; this keeps downloads synchronized and prevents pending entries bypassing the owner's selection.
- Keep paid messaging disabled until a sender connection is approved, then implement verified durable WhatsApp callback handling before enabling sends; recipient details must never appear in public market responses.
- Use Nitro's Netlify preset for independent deployments; the existing Lovable wrapper preserves the managed preview target.
- Home-screen installation is manifest-only, with no app-shell service worker; fresh signals must continue to come from the server, not offline caches.
- Reuse the shared BrandLogo asset for the site, favicon and app icons so branding remains consistent.
- Bridge EA revisions consume the existing app order protocol rather than generating local signals; this preserves Auto Trade and manual-entry behavior without changing other users' app settings.
- Signal reads require a signed-in user with an active trial, premium period or admin role, enforced by database policies and server checks; premium is granted only by the database activation function (admin approval or verified crypto payment callback), never by the browser.
- Bridge EA v4 reads live per-market signals from the key-authenticated /api/public/mt5/signal endpoint and mirrors holdDecision() in src/lib/mt5.ts; keeps EA exit logic identical to the tested app rule.
- Keep revised bridge EA source in src/mt5 and test its portable numeric functions directly; deliver a versioned Files copy so source and downloads cannot drift.
- Scope bridge loss-learning statistics by trading account and market/session/direction/entry trend; record observations as suspected causes and use broker candles only to confirm app signals, never to replace them.
- Use Firebase Authentication and the Worker-safe Firestore REST client (`src/lib/firebase/firestore.server.ts`, authenticated via `FIREBASE_SERVICE_ACCOUNT_JSON`) for all user, scan, alert, and MT5 bridge operations; store user orders under `mt5_links/{userId}/trade_orders` so no composite Firestore index is required and the app runs independently on Netlify.
- The bridge EA default App URL and the Connect MT5 allowlist text use one fixed bridge address constant, not window.location.origin; MT5 must talk to a single host regardless of where the page is opened.
- Bridge HTTP calls use a configurable multi-second timeout and retry only quick failures; the standalone host has cold starts and blocking retries would delay exits.
- Queue auto orders once per saved BUY/SELL alert (alert id kept in the per-link market slot), never from other scan entries; the bridge's gold scalper re-enters only on the app's live direction from scalpLine() in src/lib/mt5.ts and exits by the single rule mirrored by notificationExit(); MT5 trades must follow app signals, never EA-made ones.
- A connected bot's v4 signal request keeps its market scanned through liveScan() (one scan per ~50s, shared lease-free in-memory guard); trading must not depend on a separate scheduled job being configured.
- Keep storage reads inside the Firestore daily allowance: bot check-ins use the link's `pending` flag and short in-memory caches (no order search when idle, last_seen at most every 20s), the board is cached server-side, and screens poll at 20–30s only while visible; frequent polling exhausted the quota and took saved signals down.
