'use strict';
// Podcast (come su iPhone): catalogo di Apple Podcasts, feed RSS, podcast seguiti, episodi ascoltati.
(() => {
  const KEY = 'armonia.podcasts.v1';
  const listeners = new Set();
  let state = { subscriptions: [], played: [] };
  try { state = Object.assign(state, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { /* si riparte da zero */ }
  const played = new Set(state.played);
  const save = () => {
    try { localStorage.setItem(KEY, JSON.stringify({ subscriptions: state.subscriptions, played: [...played] })); } catch { /* si ignora */ }
    listeners.forEach((l) => l());
  };

  const fetchText = (url) => (window.armonia && window.armonia.fetchText
    ? window.armonia.fetchText(url)
    : fetch(url).then((r) => r.text()));

  const showId = (s) => s.feedURL || 'itunes-' + (s.collectionId || 0);

  // MARK: - Catalogo

  const parseLookup = (json) => (JSON.parse(json).results || [])
    .filter((r) => r.feedUrl && (r.collectionName || r.trackName))
    .map((r) => ({
      title: r.collectionName || r.trackName, author: r.artistName || '',
      artwork: r.artworkUrl600 || r.artworkUrl100 || null, feedURL: r.feedUrl,
      collectionId: r.collectionId || null, genre: r.primaryGenreName || null,
    }));

  async function search(term) {
    const u = `https://itunes.apple.com/search?media=podcast&country=IT&limit=40&term=${encodeURIComponent(term)}`;
    return parseLookup(await fetchText(u));
  }

  let topCache = null;
  async function top() {
    if (topCache) return topCache;
    const j = JSON.parse(await fetchText('https://rss.marketingtools.apple.com/api/v2/it/podcasts/top/50/podcasts.json'));
    topCache = ((j.feed || {}).results || []).map((r) => ({
      title: r.name, author: r.artistName || '', artwork: (r.artworkUrl100 || '').replace('100x100', '600x600') || null,
      feedURL: '', collectionId: parseInt(r.id, 10) || null, genre: ((r.genres || [])[0] || {}).name || null,
    }));
    return topCache;
  }

  async function resolveFeed(show) {
    if (show.feedURL || !show.collectionId) return show;
    const found = parseLookup(await fetchText(`https://itunes.apple.com/lookup?id=${show.collectionId}&entity=podcast&country=IT`))[0];
    if (!found) throw new Error('Questo podcast non ha un feed pubblico.');
    return { ...found, artwork: found.artwork || show.artwork };
  }

  // MARK: - Feed RSS

  const stripHTML = (s) => {
    const d = document.createElement('div');
    d.innerHTML = String(s || '').replace(/<br\s*\/?>|<\/p>/gi, '\n');
    return (d.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
  };
  const normDuration = (d) => {
    d = (d || '').trim();
    if (!d) return null;
    const secs = d.includes(':') ? d.split(':').reduce((a, x) => a * 60 + (parseFloat(x) || 0), 0) : parseFloat(d);
    return isFinite(secs) && secs > 0 ? A.fmt(secs) : null;
  };
  // Stesso identificativo dell'app per iPhone: "pod-" + primi 10 byte dello SHA-256 dell'indirizzo audio.
  const K = new Uint32Array([0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
  function sha256hex(str) {
    const msg = new TextEncoder().encode(str);
    const len = ((msg.length + 9 + 63) >> 6) << 6;
    const buf = new Uint8Array(len);
    buf.set(msg);
    buf[msg.length] = 0x80;
    const dv = new DataView(buf.buffer);
    dv.setUint32(len - 4, (msg.length * 8) >>> 0);
    dv.setUint32(len - 8, Math.floor(msg.length / 0x20000000));
    const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    const W = new Uint32Array(64);
    const rot = (x, n) => (x >>> n) | (x << (32 - n));
    for (let o = 0; o < len; o += 64) {
      for (let i = 0; i < 16; i++) W[i] = dv.getUint32(o + i * 4);
      for (let i = 16; i < 64; i++) {
        const s0 = rot(W[i - 15], 7) ^ rot(W[i - 15], 18) ^ (W[i - 15] >>> 3);
        const s1 = rot(W[i - 2], 17) ^ rot(W[i - 2], 19) ^ (W[i - 2] >>> 10);
        W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const t1 = (h + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + W[i]) >>> 0;
        const t2 = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
    }
    return [...H].map((x) => x.toString(16).padStart(8, '0')).join('');
  }
  const hash = (s) => sha256hex(s).slice(0, 20);
  A.sha256hex = sha256hex;

  const feedCache = new Map();
  async function loadFeed(show) {
    const resolved = await resolveFeed(show);
    const hit = feedCache.get(resolved.feedURL);
    if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.feed;
    const xml = new DOMParser().parseFromString(await fetchText(resolved.feedURL), 'text/xml');
    const ch = xml.querySelector('channel');
    if (!ch) throw new Error('Non riesco a leggere gli episodi di questo podcast.');
    const kid = (el, name) => [...el.children].find((c) => c.nodeName.toLowerCase() === name);
    const txt = (el, name) => { const k = kid(el, name); return k ? k.textContent.trim() : ''; };
    const s = { ...resolved };
    const chImg = kid(ch, 'itunes:image');
    const img = kid(ch, 'image');
    if (!s.artwork) s.artwork = (chImg && chImg.getAttribute('href')) || (img && txt(img, 'url')) || null;
    if (!s.author) s.author = txt(ch, 'itunes:author');
    if (!s.title) s.title = txt(ch, 'title');
    const episodes = [...ch.children].filter((c) => c.nodeName.toLowerCase() === 'item').map((it) => {
      const enc = kid(it, 'enclosure');
      const url = enc && enc.getAttribute('url');
      const type = (enc && enc.getAttribute('type')) || '';
      if (!url || (type && !/^(audio|video)/.test(type))) return null;
      const im = kid(it, 'itunes:image');
      const sums = ['content:encoded', 'description', 'itunes:summary'].map((n) => txt(it, n)).sort((a, b) => b.length - a.length);
      const date = new Date(txt(it, 'pubdate'));
      return {
        title: txt(it, 'title') || 'Episodio', date: isNaN(date) ? null : date.getTime(),
        duration: normDuration(txt(it, 'itunes:duration')), summary: stripHTML(sums[0]),
        audioURL: url, artwork: (im && im.getAttribute('href')) || null,
      };
    }).filter(Boolean);
    const feed = { show: s, description: stripHTML(txt(ch, 'description') || txt(ch, 'itunes:summary')), episodes };
    feedCache.set(resolved.feedURL, { feed, at: Date.now() });
    return feed;
  }

  /** L'episodio come brano per il player. */
  const track = (ep, show) => ({
    type: 'track', id: 'pod-' + hash(ep.audioURL), title: ep.title, artist: show.title, album: show.title,
    duration: ep.duration, thumbnail: ep.artwork || show.artwork, mediaURL: ep.audioURL,
  });

  // MARK: - Podcast seguiti

  let latest = [];
  let loadingLatest = false;
  async function refreshLatest() {
    if (loadingLatest || !state.subscriptions.length) return latest;
    loadingLatest = true;
    try {
      const all = await Promise.all(state.subscriptions.map((s) => loadFeed(s)
        .then((f) => f.episodes.slice(0, 5).map((e) => ({ show: f.show, episode: e })))
        .catch(() => [])));
      latest = all.flat().sort((a, b) => (b.episode.date || 0) - (a.episode.date || 0)).slice(0, 40);
    } finally { loadingLatest = false; }
    listeners.forEach((l) => l());
    return latest;
  }

  const same = (a, b) => showId(a) === showId(b) || (a.collectionId && a.collectionId === b.collectionId);

  A.podcasts = {
    search, top, loadFeed, track, refreshLatest, showId,
    get subscriptions() { return state.subscriptions; },
    get latest() { return latest; },
    get loadingLatest() { return loadingLatest; },
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    isSubscribed: (s) => state.subscriptions.some((x) => same(x, s)),
    toggleSubscription(s) {
      if (A.podcasts.isSubscribed(s)) {
        state.subscriptions = state.subscriptions.filter((x) => !same(x, s));
        latest = latest.filter((x) => !same(x.show, s));
        A.toast('Non segui più ' + s.title);
      } else {
        state.subscriptions.unshift(s);
        A.toast('Segui ' + s.title);
        refreshLatest();
      }
      save();
    },
    isPlayed: (t) => played.has(t.id),
    setPlayed(t, v) {
      if (v) { played.add(t.id); A.positions.clear(t.id); } else played.delete(t.id);
      save();
    },
  };
})();
