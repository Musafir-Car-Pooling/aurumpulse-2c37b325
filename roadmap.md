# Market alerts

## Simple signal-price bridge
- [x] Carry each notification's entry price and validity to Bridge EA v23.
- [x] Use a same-price market order, otherwise Buy/Sell Limit or opposite-side Buy/Sell Stop, fixed 0.01 lot, broker TP for USD 1 profit, no SL, and forced USD 2 loss close.
- [x] Update downloads and entry explanations, run app/bridge rule tests, and deliver the versioned EA.
- [ ] Compile Bridge v23 and verify market/limit execution on MT5 demo — MetaEditor and a broker terminal are unavailable here.

## Bridge loss learning revision
- [x] Replace daily-loss stop and consecutive-loss cooldown with evidence-based entry adjustments and per-loss mistake logging.
- [x] Deliver bridge v15 and execute its portable loss-learning and exit rules; app MT5 tests pass.
- [ ] Compile bridge v15 and verify mistake files plus adaptive re-entry on MT5 demo — MetaEditor and a broker terminal are unavailable here.

## Netlify launch
- [x] Configure Netlify deployment and document required external settings.
- [x] Add home-screen installation and browser install prompt (no offline caching).
- [x] Add a suitable logo, matching favicon and app icons.
- [x] Verify installation controls, metadata and mobile/desktop rendering; native install event simulated, four tests pass.
- [ ] Verify Netlify production install and full application flows — live URL returns 404; redeployment and external-hosting backend decision required because managed privileged credentials are not exportable.

- [x] Add BTCUSD, EURUSD, GBPUSD, and USDJPY without changing the gold strategy.
- [x] Add saved scanning, current-market timestamps, and stale-data protection; authenticated scanner verified in preview.
- [x] Add BUY/SELL-only app alerts and duplicate suppression.
- [x] Enable Lovable Cloud, persist scans and alerts, and create the minute-by-minute scanning schedule.
- [x] Test market selection and rule coverage; verify live BTC analysis and closed-market handling on desktop and phone.
- [x] Activate unattended production scanning — app published at aurumpulse.lovable.app; minute scanner now runs against the live app.
- [ ] Connect WhatsApp and implement/test sending, signed callbacks, delivery tracking and recovery — connection declined; approved sender/template and publishing required.- [x] 3-day free trial, Daily/Weekly/Monthly packages, signals locked after trial, manual payment review and crypto checkout.
- [ ] Crypto payments live — waiting for the user's NOWPayments API key and IPN secret.
- [x] Binance address added; admin can add/update manual methods.
- [x] Admin access for pp@gmail.com — account created on the server, email confirmed, admin role granted.
- [x] Side menu and a sign-in option stay available when Premium mode is off.
- [x] Deliver bridge EA v3 with fixed 0.01 lot, no SL/TP, and USD 1 profit exit; numeric rules tested.
- [ ] Compile bridge EA v3 and verify an entry/profit-close cycle on MT5 demo — MetaEditor and a broker terminal are unavailable here.

## Selectable auto trading
- [x] Add BTCUSD to live signals, manual entry, saved auto selection and bridge; verified live Bitcoin scan, saved selection, isolated queue tests, 75 app tests and bridge rules; deliver Bridge v19.
- [ ] Compile Bridge v19 and verify BTCUSD execution on MT5 demo — MetaEditor/broker terminal unavailable; connected MT5 is offline.
- [x] Save per-user selected markets and enforce them for automatic entries.
- [x] Add pair selection on home and Connect MT5; preserve manual entries.
- [x] Keep confirmed XAUUSD, EURUSD, GBPUSD, USDJPY, USDCHF; remove BTCUSD/USTEC from active feeds and bridge.
- [x] Test saved selection and automatic queue; deliver Bridge v18 with synchronized app download.
- [ ] Compile Bridge v18 and verify real selected-pair execution on MT5 demo — MetaEditor/broker terminal unavailable and connected user's MT5 is offline; all five markets are closed on Saturday.

## Independent Firebase / Netlify migration
- [x] Connect new Firebase Authentication and Firestore project securely.
- [x] Move saved scans, selected-market auto queue and MT5 key/poll/report operations to Firestore transactions.
- [x] Replace managed scanner with a Netlify scheduled function and document deployment settings.
- [x] Verify Firebase Firestore connection, saved selection and bridge protocol without placing live trades.
- [ ] Verify deployed Netlify and MT5 execution — requires redeployment and a broker terminal.

## Saved signals keep going down
- [x] Cut storage reads/writes from bot check-ins and screen refreshes (daily allowance was exhausted); health check now reports `quota`.
- [ ] Netlify site still reports `missing` — owner must add FIREBASE_SERVICE_ACCOUNT_JSON in Netlify and redeploy.
- [ ] Publish the Lovable site so it gets the lighter refresh too.

## Bridge v24 XAUUSD scalper
- [x] Fix "could not calculate a USD 1 TP" rejections (sub-cent tick profit) and enter without TP as a fallback.
- [x] Scalper re-enters XAUUSD on the app's live signal; connected bot keeps the market scanned.
- [ ] Publish the Lovable site so the bot's new signal address is live, then compile v24 and run on MT5 demo — needs the owner's terminal.

## Dashboard open trades & side-menu auto trade (v25)
- [x] Show MT5 open trades with live profit/loss and a Close button on the home dashboard.
- [x] Move Auto Trade controls out of the home screen (and Connect MT5) into the side menu only.
- [x] Bridge EA v25 reports open bot trades and executes dashboard Close requests.
- [ ] Publish the Lovable site, compile v25 in MT5 and test live close on demo — needs the owner's terminal.
