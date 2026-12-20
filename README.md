# Tele24

A calm, playful teleprompter. Save scripts in colourful folders, press **Roll it**, and read along while Teli, the little mint mascot, keeps you company.

## What it does

- **Folders and scripts:** make folders (each with its own colour and sticker), paste or type scripts, search them, and move them between folders. Everything autosaves.
- **Prompter:** smooth scrolling with speeds from 🐌 Snail to 🚀 Rocket, text sizes from 24 to 160px, an adjustable reading line, line spacing, text width, a 3‑2‑1 countdown, four calm themes (Mint, Lagoon, Night, Paper), and mirror or upside-down modes for glass rigs.
- **Elgato Prompter / second screen:** press **On my Prompter**. The script opens in its own window on the second screen (placed automatically in Chrome and Edge when you allow window management). Click **Fill this screen** on it, then run everything from the remote on your main screen. Mirror stays off, because the Elgato Prompter's glass flips the image for you.
- **Controls:** tap the text or press Space to play or pause. ↑↓ change speed, + and − change size, ←→ jump, M mirrors, R goes back to the top, Esc exits. Most Bluetooth presentation remotes work too.
- **Works offline** and can be installed to your home screen. The screen stays awake while you read.

## Where your scripts live

Scripts are stored in your browser on this device (IndexedDB). Use **Backup** to download a copy, and **Import** to bring it into another browser or computer.

## Develop

```bash
npm install
npm run dev      # local dev server
npm run build    # type-check and build to dist/
```

## Deploy

Cloudflare Workers Builds is connected to this repo. Every push to `main` runs `npm run build` and `npx wrangler deploy`, which publishes `dist/` as static assets (see `wrangler.jsonc`).
