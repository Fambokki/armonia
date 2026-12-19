'use strict';
// Testi dei brani da LRCLIB (lrclib.net), sincronizzati quando possibile. Stessa logica dell'app per iPhone.
(() => {
  const cache = new Map();
  const NOISE = 'official|video|audio|lyric|testo|visualizer|remaster|hd|4k|mv|clip|live session|videoclip';

  const clean = (s) => String(s || '')
    .replace(new RegExp(`\\s*[\\(\\[][^\\)\\]]*(${NOISE}|feat|ft\\.)[^\\)\\]]*[\\)\\]]`, 'gi'), '')
    .replace(/\s+(feat\.?|ft\.)\s.*$/i, '')
    .replace(/\s*\|.*$/, '')
    .trim();

  /** Titolo e artista ripuliti (niente "Official Video", "feat.", " - Topic"). */
  function query(t, duration) {
    let title = t.title || '';
    let artist = t.artist || '';
    const parts = title.split(' - ');
    if (parts.length >= 2) {
      const first = parts[0].toLowerCase();
      const a = artist.toLowerCase();
      if (!a || first.includes(a) || a.includes(first) || a.endsWith('topic') || a.endsWith('vevo')) {
        artist = parts[0];
        title = parts.slice(1).join(' - ');
      }
    }
    for (const sep of [', ', ' & ', ' e ', ' x ', ' X ', ' feat', ' ft.', ' Feat', ' Ft.', ' • ']) {
      const i = artist.indexOf(sep);
      if (i > 0) artist = artist.slice(0, i);
    }
    artist = artist.replace(' - Topic', '').replace('VEVO', '').trim();
    return { title: clean(title), artist, album: t.album || '', duration: duration || A.parseDur(t.duration) || 0 };
  }

  function parseLRC(text) {
    const out = [];
    for (const raw of String(text).split(/\r?\n/)) {
      const tags = [...raw.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)];
      if (!tags.length) continue;
      const last = tags[tags.length - 1];
      const line = raw.slice(last.index + last[0].length).trim();
      for (const m of tags) out.push({ time: +m[1] * 60 + parseFloat(m[2].replace(':', '.')), text: line });
    }
    return out.sort((a, b) => a.time - b.time);
  }

  function make(it) {
    if (!it) return null;
    if (it.syncedLyrics) {
      const lines = parseLRC(it.syncedLyrics);
      if (lines.length) return { synced: true, lines };
    }
    if (it.plainLyrics) return { synced: false, lines: it.plainLyrics.split(/\r?\n/).map((text) => ({ time: null, text })) };
    if (it.instrumental) return { synced: false, instrumental: true, lines: [] };
    return null;
  }

  const UA = { 'User-Agent': 'Armonia/2.0 (https://github.com/Fambokki/armonia)' };
  const get = (path, params) => {
    const qs = new URLSearchParams(params).toString();
    const url = `https://lrclib.net/api/${path}?${qs}`;
    return A.net ? A.net(url, { headers: UA, timeout: 15000 }) : fetch(url);
  };

  async function fetchLyrics(q) {
    if (!q.title) return null;
    if (q.duration > 0) {
      const params = { track_name: q.title, artist_name: q.artist, duration: String(Math.round(q.duration)) };
      if (q.album) params.album_name = q.album;
      const r = await get('get', params);
      if (r.ok) { const l = make(await r.json()); if (l) return l; }
    }
    const r = await get('search', { track_name: q.title, artist_name: q.artist });
    if (!r.ok) { if (r.status >= 500) throw new Error('LRCLIB non risponde'); return null; }
    const list = (await r.json()) || [];
    const ok = list.filter((x) => !q.duration || Math.abs((x.duration || q.duration) - q.duration) <= 6);
    return make(ok.find((x) => x.syncedLyrics) || ok.find((x) => x.plainLyrics) || ok[0]);
  }

  /** Testo di un brano: { synced, lines:[{time,text}], instrumental } oppure null se non c'è. */
  A.lyrics = async (t, duration) => {
    if (!t) return null;
    if (cache.has(t.id)) return cache.get(t.id);
    const l = await fetchLyrics(query(t, duration));
    cache.set(t.id, l);
    return l;
  };
  A.lyrics.query = query;
  A.lyrics.parseLRC = parseLRC;
})();
