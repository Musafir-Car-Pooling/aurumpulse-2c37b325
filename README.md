# Aurumpulse

Create a live real-time gold xauusd signal and technical analysis provider , once i press the button signal now that time check the market and provide the signal of that time or for next hour or during an hour.

This project was built with [Lovable](https://lovable.dev).

**Launch address**: https://aurumpulsefx.netlify.app

## Netlify deployment

The repository includes `netlify.toml` and Nitro's `netlify` preset. Import the
GitHub repository into Netlify, use `npm run build`, publish `dist`, and use
Node 22. Nitro generates server functions and routing: do not add a catch-all
redirect to `index.html` or publish only Vite's client output.

### Required configuration before launch

This is a full-stack application, not a static-only website. GitHub sync does
not transfer hosted authentication settings, private secrets, or schedules.

- The app connects directly to Firebase project `aurumpulse-2760f` for
  Authentication and Firestore. No Lovable Cloud credentials are required.
- In Netlify → Site configuration → Environment variables, add a server-only
  secret named `FIREBASE_SERVICE_ACCOUNT_JSON` containing the full JSON text of
  the Firebase service account private key for `aurumpulse-2760f`. Never prefix
  it with `VITE_`.
- In Firebase Console → Authentication → Settings → Authorized domains, add
  `aurumpulsefx.netlify.app` so email and Google sign-in work on the live site.
- Background market scanning runs via `netlify/functions/scan-markets.ts` every
  minute on Netlify once deployed.
- For the MT5 EA, set its Base URL and MT5 WebRequest allowlist to
  `https://aurumpulsefx.netlify.app` after deploying to Netlify.

Self-hosting guide: https://docs.lovable.dev/tips-tricks/self-hosting

### Home-screen installation (PWA)

The app has a standalone manifest, matching 192/512px icons, a maskable icon,
Apple touch icon and favicon. Chrome/Edge can show a native install dialog
when the browser offers it. The app also has an Install app button; Safari
shows Share → Add to Home Screen instructions. Installed apps stop showing
the install offer. No service worker or offline market caching is enabled.
Signals need internet; installation does not add background push notifications.

### Launch verification checklist

After redeploying, check `/`, `/auth`, `/packages`, `/admin`, and `/mt5` with a
direct navigation and refresh. Confirm the manifest and icon URLs return 200.
Then verify email/Google sign-in, a real saved market scan, manual proof upload
and admin approval, and MT5 polling on a demo account. Crypto callbacks require
the provider secrets and a verified payment. Native app installation must be
checked in an eligible browser on the HTTPS deployment; the preview is not
evidence that the Netlify installation or backend works.

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/c8c090ea-6d76-47eb-84d5-e821be6528e6).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
