# Shipped '26

Everything you shipped on Netlify in 2026, printed on one shipping label: deploys, previews, rescues, late nights, streaks, frameworks and the agents that helped.

Built for Netlify Unwrapped, week 2 (work tools or year in review).

## How it works

1. **Sign in with Netlify** (OAuth implicit grant). The token stays in your browser tab.
2. The page reads your year **straight from `api.netlify.com`** in the browser: your projects updated this year (up to 60), their deploys, and your Agent Runners runs and sessions.
3. `src/stats.ts` turns that into numbers: deploys per day, month and hour, previews vs production, rescues (a failed deploy followed by a green one on the same project within 48 hours), the longest daily streak, frameworks, and agents, models and tokens.
4. Only anonymous totals go to the server:
   - **Netlify AI Gateway** writes the captions (`netlify/functions/story.mts`). The model never writes a number: it writes `{placeholders}`, and the page fills them in. A line with its own digit, an unknown placeholder or a link is thrown away and replaced with a hand-written one, so a model can't put a wrong number on your year.
   - **Netlify Database** stores the caption cache (similar years share one story, so the model is asked once), a spend log with a daily cap, the community pulse (where you land among everyone who unwrapped, counted once per builder through a one-way hash), and share labels at `/y/<id>`.
5. **See a sample year** works without an account.

```
browser ──token──▶ api.netlify.com           (sites, deploys, agent runners)
   │
   └─totals only─▶ /api/story  ─▶ AI Gateway  (captions)   ┐
                   /api/pulse                 (percentile)  ├─ Netlify Database
                   /api/share                 (share label) ┘
```

## Run it

```bash
npm install
npm test          # stats, rescues, streaks, caption rules
npx vite          # local Netlify emulation with a local Postgres
npx netlify database migrations apply
```

Set `VITE_NETLIFY_CLIENT_ID` to the id of a Netlify OAuth application whose redirect URI is your site's root URL.

## Privacy

See [`/privacy`](privacy.html). In short: the token never leaves the tab, project names leave it only if you switch them on for a share link, and the server keeps totals, not deploy records.

## Credits

Archivo (Omnibus-Type) and IBM Plex Mono (IBM), both SIL Open Font License, via Fontsource. Everything else, including the barcodes, is drawn in code.

## License

MIT
