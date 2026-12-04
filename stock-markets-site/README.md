# Meridian — Markets, clearly

A premium editorial marketing site about stock markets as craft and atmosphere.
Not a trading app. Sample index figures are illustrative only—not live feeds or advice.

## Brand

- **Name:** Meridian
- **Voice:** calm, precise, editorial
- **Palette:** mist stone, ink navy, verdigris
- **Type:** Syne (display) + Literata (body)

## Run

```bash
cd stock-markets-site
npm install
npm run dev
```

Dev server defaults to **http://localhost:5174**.

```bash
npm run build   # static output in dist/
npm run preview
```

## Structure

- `index.html` — semantic single-page layout
- `src/styles.css` — design system (CSS variables)
- `src/main.js` — reveal motion, charts bootstrap, demo form
- `src/charts.js` — illustrative candlestick / sparkline / compare canvases
- `public/images/` — editorial photography (exchange floor, desk, skyline)
- `public/favicon.svg`

Live charts and quotes stream via TradingView public widgets (candles, volume, MAs).
Independent from the Matter.js hackathon app at the repo root. Not financial advice.
