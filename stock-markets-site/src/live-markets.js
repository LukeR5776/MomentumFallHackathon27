/**
 * Live market embeds via TradingView public widgets (real market data).
 * Attribution required by TradingView terms — keep the copyright nodes.
 */

function loadScriptOnce(src) {
  if (document.querySelector(`script[src="${src}"]`)) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(s);
  });
}

function mountEmbed(container, scriptSrc, config) {
  if (!container) return;
  // Rebuild container; TradingView reads JSON from the script's text node.
  const wrap = document.createElement('div');
  wrap.className = 'tradingview-widget-container';
  wrap.style.height = '100%';
  wrap.style.width = '100%';

  const widgetHost = document.createElement('div');
  widgetHost.className = 'tradingview-widget-container__widget';
  widgetHost.style.height = '100%';
  widgetHost.style.width = '100%';
  wrap.appendChild(widgetHost);

  const copyright = document.createElement('div');
  copyright.className = 'tradingview-widget-copyright';
  copyright.innerHTML =
    '<a href="https://www.tradingview.com/" rel="noopener nofollow" target="_blank"><span class="blue-text">Track all markets on TradingView</span></a>';
  wrap.appendChild(copyright);

  const script = document.createElement('script');
  script.type = 'text/javascript';
  script.src = scriptSrc;
  script.async = true;
  script.textContent = JSON.stringify(config);

  container.replaceChildren(wrap);
  wrap.appendChild(script);
}

/** Guaranteed live advanced chart via TradingView iframe embed */
export function mountAdvancedChartIframe(container, symbol = 'FOREXCOM:NSXUSD') {
  if (!container) return;
  const config = {
    autosize: true,
    symbol,
    interval: '5',
    timezone: 'America/New_York',
    theme: 'dark',
    style: '1',
    locale: 'en',
    allow_symbol_change: true,
    calendar: false,
    hide_top_toolbar: false,
    hide_legend: false,
    save_image: false,
    backgroundColor: 'rgba(11, 16, 24, 1)',
    gridColor: 'rgba(242, 242, 242, 0.06)',
    studies: ['STD;SMA'],
    support_host: 'https://www.tradingview.com',
  };
  const hash = encodeURIComponent(JSON.stringify(config));
  const src = `https://www.tradingview-widget.com/embed-widget/advanced-chart/?locale=en#${hash}`;
  container.replaceChildren();
  const frame = document.createElement('iframe');
  frame.title = `Live chart ${symbol}`;
  frame.src = src;
  frame.style.width = '100%';
  frame.style.height = '100%';
  frame.style.border = '0';
  frame.setAttribute('allowtransparency', 'true');
  frame.setAttribute('scrolling', 'no');
  frame.setAttribute(
    'allow',
    'clipboard-write; encrypted-media; fullscreen; picture-in-picture',
  );
  container.appendChild(frame);
}

export function mountTickerTape(el) {
  mountEmbed(el, 'https://s3.tradingview.com/external-embedding/embed-widget-ticker-tape.js', {
    symbols: [
      { proName: 'FOREXCOM:SPXUSD', title: 'S&P 500' },
      { proName: 'FOREXCOM:NSXUSD', title: 'US 100' },
      { proName: 'FOREXCOM:DJI', title: 'Dow 30' },
      { proName: 'INDEX:NKY', title: 'Nikkei 225' },
      { proName: 'INDEX:DEU40', title: 'DAX' },
      { proName: 'FX_IDC:EURUSD', title: 'EUR/USD' },
      { proName: 'BITSTAMP:BTCUSD', title: 'Bitcoin' },
      { description: 'Apple', proName: 'NASDAQ:AAPL' },
      { description: 'Microsoft', proName: 'NASDAQ:MSFT' },
      { description: 'NVIDIA', proName: 'NASDAQ:NVDA' },
    ],
    showSymbolLogo: true,
    isTransparent: false,
    displayMode: 'adaptive',
    colorTheme: 'dark',
    locale: 'en',
  });
}

export function mountAdvancedChart(el, symbol = 'FOREXCOM:NSXUSD') {
  // Prefer iframe for reliable remounts when switching symbols
  mountAdvancedChartIframe(el, symbol);
}

export function mountMarketOverview(el) {
  mountEmbed(el, 'https://s3.tradingview.com/external-embedding/embed-widget-market-overview.js', {
    colorTheme: 'dark',
    dateRange: '1D',
    showChart: true,
    locale: 'en',
    largeChartUrl: '',
    isTransparent: false,
    showSymbolLogo: true,
    showFloatingTooltip: true,
    width: '100%',
    height: '100%',
    plotLineColorGrowing: 'rgba(34, 171, 148, 1)',
    plotLineColorFalling: 'rgba(200, 80, 60, 1)',
    gridLineColor: 'rgba(240, 243, 250, 0.06)',
    scaleFontColor: 'rgba(180, 190, 200, 1)',
    belowLineFillColorGrowing: 'rgba(34, 171, 148, 0.12)',
    belowLineFillColorFalling: 'rgba(200, 80, 60, 0.12)',
    belowLineFillColorGrowingBottom: 'rgba(34, 171, 148, 0)',
    belowLineFillColorFallingBottom: 'rgba(200, 80, 60, 0)',
    symbolActiveColor: 'rgba(34, 171, 148, 0.12)',
    tabs: [
      {
        title: 'Indices',
        symbols: [
          { s: 'FOREXCOM:SPXUSD', d: 'S&P 500' },
          { s: 'FOREXCOM:NSXUSD', d: 'US 100' },
          { s: 'FOREXCOM:DJI', d: 'Dow 30' },
          { s: 'INDEX:NKY', d: 'Nikkei 225' },
          { s: 'INDEX:DEU40', d: 'DAX' },
          { s: 'CAPITALCOM:UK100', d: 'FTSE 100' },
        ],
      },
      {
        title: 'Shares',
        symbols: [
          { s: 'NASDAQ:AAPL', d: 'Apple' },
          { s: 'NASDAQ:MSFT', d: 'Microsoft' },
          { s: 'NASDAQ:NVDA', d: 'NVIDIA' },
          { s: 'NASDAQ:AMZN', d: 'Amazon' },
          { s: 'NASDAQ:TSLA', d: 'Tesla' },
          { s: 'NYSE:JPM', d: 'JPMorgan' },
        ],
      },
      {
        title: 'Futures',
        symbols: [
          { s: 'CME_MINI:ES1!', d: 'S&P Futures' },
          { s: 'CME_MINI:NQ1!', d: 'Nasdaq Futures' },
          { s: 'CBOT_MINI:YM1!', d: 'Dow Futures' },
          { s: 'COMEX:GC1!', d: 'Gold' },
        ],
      },
    ],
  });
}

export function mountSymbolOverview(el, symbol, title) {
  mountEmbed(el, 'https://s3.tradingview.com/external-embedding/embed-widget-symbol-overview.js', {
    symbols: [[`${title}|1D`, `${symbol}|1D`]],
    chartOnly: false,
    width: '100%',
    height: '100%',
    locale: 'en',
    colorTheme: 'dark',
    autosize: true,
    showVolume: true,
    showMA: true,
    hideDateRanges: false,
    hideMarketStatus: false,
    hideSymbolLogo: false,
    scalePosition: 'right',
    scaleMode: 'Normal',
    fontFamily: 'Syne, sans-serif',
    fontSize: '10',
    noTimeScale: false,
    valuesTracking: '1',
    changeMode: 'price-and-percent',
    chartType: 'area',
    lineWidth: 2,
    lineType: 0,
    dateRanges: ['1d|1', '1m|30', '3m|60', '12m|1D', '60m|1W', 'all|1M'],
  });
}

export function mountMiniSymbol(el, symbol) {
  mountEmbed(el, 'https://s3.tradingview.com/external-embedding/embed-widget-mini-symbol-overview.js', {
    symbol,
    width: '100%',
    height: '100%',
    locale: 'en',
    dateRange: '1D',
    colorTheme: 'dark',
    isTransparent: false,
    autosize: true,
    largeChartUrl: '',
  });
}

/** Live quote board (indices + mega-caps) */
export function mountMarketQuotes(el) {
  mountEmbed(el, 'https://s3.tradingview.com/external-embedding/embed-widget-market-quotes.js', {
    width: '100%',
    height: 260,
    symbolsGroups: [
      {
        name: 'US indices',
        symbols: [
          { name: 'FOREXCOM:SPXUSD', displayName: 'S&P 500' },
          { name: 'FOREXCOM:NSXUSD', displayName: 'US 100' },
          { name: 'FOREXCOM:DJI', displayName: 'Dow 30' },
          { name: 'CAPITALCOM:UK100', displayName: 'FTSE 100' },
          { name: 'INDEX:NKY', displayName: 'Nikkei 225' },
          { name: 'INDEX:DEU40', displayName: 'DAX' },
        ],
      },
      {
        name: 'Mega-caps',
        symbols: [
          { name: 'NASDAQ:AAPL', displayName: 'Apple' },
          { name: 'NASDAQ:MSFT', displayName: 'Microsoft' },
          { name: 'NASDAQ:NVDA', displayName: 'NVIDIA' },
          { name: 'NASDAQ:AMZN', displayName: 'Amazon' },
          { name: 'NASDAQ:TSLA', displayName: 'Tesla' },
          { name: 'NASDAQ:META', displayName: 'Meta' },
        ],
      },
    ],
    showSymbolLogo: true,
    isTransparent: false,
    colorTheme: 'dark',
    locale: 'en',
  });
}

export { loadScriptOnce };
