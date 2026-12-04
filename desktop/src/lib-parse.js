'use strict';
(() => {
// Lettura delle pagine di YouTube Music (stessa logica dell'app iOS, InnertubeParsing.swift).
// Il JSON di Innertube cambia spesso forma: si cercano i "mattoni" noti ovunque si trovino.

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function collect(node, key, visit) {
  if (Array.isArray(node)) { for (const v of node) collect(v, key, visit); return; }
  if (!isObj(node)) return;
  for (const [k, v] of Object.entries(node)) {
    if (k === key && isObj(v)) visit(v);
    else collect(v, key, visit);
  }
}

function firstValue(node, key) {
  if (Array.isArray(node)) {
    for (const v of node) { const f = firstValue(v, key); if (f !== undefined) return f; }
    return undefined;
  }
  if (!isObj(node)) return undefined;
  if (key in node) return node[key];
  for (const v of Object.values(node)) { const f = firstValue(v, key); if (f !== undefined) return f; }
  return undefined;
}

function text(o) {
  if (!isObj(o)) return null;
  if (typeof o.simpleText === 'string') return o.simpleText;
  if (Array.isArray(o.runs)) {
    const s = o.runs.map((r) => r.text || '').join('');
    return s || null;
  }
  return null;
}

function thumbnail(o) {
  if (!o) return null;
  const arr = firstValue(o, 'thumbnails');
  if (!Array.isArray(arr) || !arr.length) return null;
  let u = arr[arr.length - 1].url || null;
  if (u && u.startsWith('//')) u = 'https:' + u;
  return u;
}

const TYPE_WORDS = new Set(['Brano', 'Song', 'Video', 'Episodio', 'Episode']);
const isDuration = (s) => /^\d+:\d{2}(:\d{2})?$/.test(s);

function parseListItem(r) {
  const cols = (r.flexColumns || [])
    .map((c) => c.musicResponsiveListItemFlexColumnRenderer && c.musicResponsiveListItemFlexColumnRenderer.text)
    .filter(Boolean);
  if (!cols.length) return null;
  const title = text(cols[0]);
  if (!title) return null;

  let id = r.playlistItemData && r.playlistItemData.videoId;
  if (!id && Array.isArray(cols[0].runs)) {
    const nav = cols[0].runs[0] && cols[0].runs[0].navigationEndpoint;
    id = nav && nav.watchEndpoint && nav.watchEndpoint.videoId;
  }
  if (!id) return null;

  let parts = [];
  if (cols.length > 1) {
    const s = text(cols[1]);
    if (s) parts = s.split(' • ').map((x) => x.trim()).filter(Boolean);
  }
  if (parts.length && TYPE_WORDS.has(parts[0])) parts.shift();

  let duration = null;
  if (parts.length && isDuration(parts[parts.length - 1])) duration = parts.pop();
  if (!duration && Array.isArray(r.fixedColumns)) {
    const f = r.fixedColumns[0] && r.fixedColumns[0].musicResponsiveListItemFixedColumnRenderer;
    const s = f && text(f.text);
    if (s && isDuration(s)) duration = s;
  }

  // Link all'artista e all'album, se presenti (servono per aprirne la pagina dalla tabella dei brani).
  let artistId = null, albumId = null;
  if (cols[1] && Array.isArray(cols[1].runs)) {
    for (const run of cols[1].runs) {
      const be = run.navigationEndpoint && run.navigationEndpoint.browseEndpoint;
      if (!be) continue;
      const pt = firstValue(be, 'pageType') || '';
      if (!artistId && (pt.includes('ARTIST') || (be.browseId || '').startsWith('UC'))) artistId = be.browseId;
      if (!albumId && (pt.includes('ALBUM') || (be.browseId || '').startsWith('MPRE'))) albumId = be.browseId;
    }
  }

  return {
    type: 'track', id, title,
    artist: parts[0] || '',
    album: parts.length > 1 ? parts[1] : null,
    duration,
    thumbnail: thumbnail(r.thumbnail),
    artistId, albumId,
  };
}

const ARTIST_SKIP = new Set(['Brano', 'Song', 'Video', 'Singolo', 'Single', 'EP', 'Album']);
function artistFrom(subtitle) {
  return (subtitle || '').split(' • ').map((s) => s.trim()).find((s) => s && !ARTIST_SKIP.has(s)) || '';
}

function kindForId(id) {
  if (id.startsWith('MPRE')) return 'album';
  if (id.startsWith('UC')) return 'artist';
  if (/^(VL|PL|RD|OLAK)/.test(id)) return 'playlist';
  return 'other';
}

function kindOf(be, id) {
  const pt = firstValue(be, 'pageType') || '';
  if (pt.includes('ARTIST') || pt.includes('USER_CHANNEL')) return 'artist';
  if (pt.includes('ALBUM') || pt.includes('AUDIOBOOK')) return 'album';
  if (pt.includes('PLAYLIST')) return 'playlist';
  return kindForId(id);
}

const collection = (be, title, subtitle, thumb) => ({
  type: 'collection', browseId: be.browseId, params: be.params || null,
  title, subtitle: subtitle || '', thumbnail: thumb, kind: kindOf(be, be.browseId),
});

function responsiveItem(r) {
  const t = parseListItem(r);
  if (t) return t;
  const be = r.navigationEndpoint && r.navigationEndpoint.browseEndpoint;
  if (!be || !be.browseId) return null;
  const cols = (r.flexColumns || [])
    .map((c) => c.musicResponsiveListItemFlexColumnRenderer && c.musicResponsiveListItemFlexColumnRenderer.text)
    .filter(Boolean);
  const title = cols[0] && text(cols[0]);
  if (!title) return null;
  return collection(be, title, cols[1] ? text(cols[1]) || '' : '', thumbnail(r.thumbnail));
}

function twoRowItem(r) {
  const title = text(r.title);
  if (!title) return null;
  const subtitle = text(r.subtitle) || '';
  const thumb = thumbnail(r.thumbnailRenderer);
  const nav = r.navigationEndpoint || {};
  if (nav.browseEndpoint && nav.browseEndpoint.browseId) return collection(nav.browseEndpoint, title, subtitle, thumb);
  if (nav.watchEndpoint && nav.watchEndpoint.videoId) {
    return { type: 'track', id: nav.watchEndpoint.videoId, title, artist: artistFrom(subtitle), album: null, duration: null, thumbnail: thumb };
  }
  if (nav.watchPlaylistEndpoint && nav.watchPlaylistEndpoint.playlistId) {
    return { type: 'collection', browseId: 'VL' + nav.watchPlaylistEndpoint.playlistId, params: null, title, subtitle, thumbnail: thumb, kind: 'playlist' };
  }
  return null;
}

function genericItem(r) {
  const title = text(r.title);
  if (!title) return null;
  const subtitle = text(r.subtitle) || text(r.description) || '';
  const thumb = thumbnail(r.thumbnail || r.thumbnailRenderer);
  const nav = r.navigationEndpoint || r.onTap || {};
  const be = firstValue(nav, 'browseEndpoint');
  if (isObj(be) && be.browseId) return collection(be, title, subtitle, thumb);
  const w = firstValue(r, 'watchEndpoint');
  if (isObj(w) && w.videoId) return { type: 'track', id: w.videoId, title, artist: artistFrom(subtitle), album: null, duration: null, thumbnail: thumb };
  return null;
}

function cardItem(s) {
  const title = text(s.title);
  const runs = s.title && s.title.runs;
  const nav = runs && runs[0] && runs[0].navigationEndpoint;
  if (!title || !nav) return null;
  const subtitle = text(s.subtitle) || '';
  const thumb = thumbnail(s.thumbnail);
  if (nav.browseEndpoint && nav.browseEndpoint.browseId) return collection(nav.browseEndpoint, title, subtitle, thumb);
  if (nav.watchEndpoint && nav.watchEndpoint.videoId) {
    return { type: 'track', id: nav.watchEndpoint.videoId, title, artist: artistFrom(subtitle), album: null, duration: null, thumbnail: thumb };
  }
  return null;
}

const itemId = (it) => (it.type === 'track' ? 't-' + it.id : 'c-' + it.browseId + (it.params || ''));

function items(arr) {
  if (!Array.isArray(arr)) return [];
  const out = [], seen = new Set();
  for (const e of arr) {
    let it = null;
    if (e.musicResponsiveListItemRenderer) it = responsiveItem(e.musicResponsiveListItemRenderer);
    else if (e.musicTwoRowItemRenderer) it = twoRowItem(e.musicTwoRowItemRenderer);
    else if (e.musicTwoColumnItemRenderer || e.musicMultiRowListItemRenderer) it = genericItem(e.musicTwoColumnItemRenderer || e.musicMultiRowListItemRenderer);
    if (it && !seen.has(itemId(it))) { seen.add(itemId(it)); out.push(it); }
  }
  return out;
}

const target = (be, title) => (be && be.browseId ? { browseId: be.browseId, params: be.params || null, title: title || '' } : null);

const SHELVES = new Set([
  'musicShelfRenderer', 'musicPlaylistShelfRenderer', 'musicCarouselShelfRenderer', 'gridRenderer',
  'musicCardShelfRenderer', 'gridContinuation', 'musicShelfContinuation', 'musicPlaylistShelfContinuation',
]);
const ITEM_KEYS = new Set(['musicResponsiveListItemRenderer', 'musicTwoRowItemRenderer', 'musicTwoColumnItemRenderer', 'musicMultiRowListItemRenderer']);
const SKIP = new Set(['header', 'frameworkUpdates', 'responseContext']);

function section(kind, s, carousels) {
  switch (kind) {
    case 'musicShelfRenderer':
    case 'musicPlaylistShelfRenderer': {
      const title = text(s.title) || '';
      let more = null;
      if (s.bottomEndpoint && s.bottomEndpoint.browseEndpoint) more = target(s.bottomEndpoint.browseEndpoint, title);
      else if (s.title && s.title.runs && s.title.runs[0] && s.title.runs[0].navigationEndpoint) {
        more = target(s.title.runs[0].navigationEndpoint.browseEndpoint, title);
      }
      return { title, items: items(s.contents), more, carousel: false, rows: 1 };
    }
    case 'musicCarouselShelfRenderer': {
      const h = s.header && s.header.musicCarouselShelfBasicHeaderRenderer;
      const title = (h && text(h.title)) || '';
      const be = h && h.moreContentButton ? firstValue(h.moreContentButton, 'browseEndpoint') : null;
      const rows = parseInt(s.numItemsPerColumn, 10) || 1;
      return { title, items: items(s.contents), more: target(be, title), carousel: carousels, rows: Math.max(1, rows) };
    }
    case 'gridRenderer':
    case 'gridContinuation': {
      const h = s.header && s.header.gridHeaderRenderer;
      return { title: (h && text(h.title)) || '', items: items(s.items), more: null, carousel: false, rows: 1 };
    }
    case 'musicShelfContinuation':
    case 'musicPlaylistShelfContinuation':
      return { title: '', items: items(s.contents), more: null, carousel: false, rows: 1 };
    case 'musicCardShelfRenderer': {
      const list = [];
      const top = cardItem(s);
      if (top) list.push(top);
      return { title: 'Risultato principale', items: list.concat(items(s.contents)), more: null, carousel: false, rows: 1, top: true };
    }
    default:
      return null;
  }
}

function walk(node, carousels, out) {
  if (Array.isArray(node)) { for (const v of node) walk(v, carousels, out); return; }
  if (!isObj(node)) return;
  for (const key of Object.keys(node).sort()) {
    const v = node[key];
    if (SHELVES.has(key) && isObj(v)) {
      const s = section(key, v, carousels);
      if (s) out.push(s);
    } else if (!SKIP.has(key)) {
      walk(v, carousels, out);
    }
  }
}

function collectItems(node, out) {
  if (Array.isArray(node)) { for (const v of node) collectItems(v, out); return; }
  if (!isObj(node)) return;
  for (const [k, v] of Object.entries(node)) {
    if (ITEM_KEYS.has(k) && isObj(v)) out.push({ [k]: v });
    else if (!SKIP.has(k)) collectItems(v, out);
  }
}

function sections(root, carousels) {
  let out = [];
  walk(root, carousels, out);
  out = out.filter((s) => s.items.length);
  if (!out.length) {
    const loose = [];
    collectItems(root, loose);
    const list = items(loose);
    if (list.length) out = [{ title: '', items: list, more: null, carousel: false, rows: 1 }];
  }
  return out;
}

function continuation(json) {
  const d = firstValue(json, 'nextContinuationData');
  if (isObj(d) && d.continuation) return { kind: 'legacy', token: d.continuation };
  let cont = null;
  collect(json, 'continuationItemRenderer', (r) => {
    if (cont) return;
    const cmd = firstValue(r, 'continuationCommand');
    if (isObj(cmd) && cmd.token) cont = { kind: 'modern', token: cmd.token };
  });
  return cont;
}

function homeFeed(json) {
  const chips = [];
  collect(json, 'chipCloudChipRenderer', (c) => {
    const title = text(c.text);
    if (!title) return;
    const be = c.navigationEndpoint && c.navigationEndpoint.browseEndpoint;
    chips.push({ title, params: (be && be.params) || null });
  });
  return { sections: sections(json, true), chips, continuation: continuation(json) };
}

const HEADER_KEYS = ['musicResponsiveHeaderRenderer', 'musicImmersiveHeaderRenderer', 'musicVisualHeaderRenderer',
  'musicDetailHeaderRenderer', 'musicEditablePlaylistDetailHeaderRenderer'];

function page(json, fallbackTitle, browseId) {
  let header = null;
  for (const k of HEADER_KEYS) {
    const h = firstValue(json, k);
    if (isObj(h)) { header = h; break; }
  }
  if (header && isObj(header.header)) {
    const h = firstValue(header.header, 'musicResponsiveHeaderRenderer');
    if (isObj(h)) header = h;
  }
  const title = (header && text(header.title)) || fallbackTitle || '';
  const strapline = header ? text(header.straplineTextOne) : null;
  const subtitle = strapline || (header && text(header.subtitle)) || '';
  const second = header ? text(header.secondSubtitle) : null;
  const description = header ? text(firstValue(header.description || {}, 'description') || header.description) : null;
  const thumb = header ? (thumbnail(header.thumbnail) || thumbnail(header)) : null;
  const kind = kindForId(browseId);

  const secs = sections(json, true);
  if (kind !== 'artist') {
    const artist = strapline || subtitle.split(' • ')[1] || '';
    for (const s of secs) {
      s.items = s.items.map((it) => {
        if (it.type !== 'track') return it;
        return {
          ...it,
          thumbnail: it.thumbnail || thumb,
          artist: it.artist || artist,
          album: it.album || (kind === 'album' ? title : null),
          albumId: it.albumId || (kind === 'album' ? browseId : null),
        };
      });
    }
  }
  return { title, subtitle, second: second || '', description: description || '', thumbnail: thumb, kind, sections: secs, continuation: continuation(json) };
}

function radio(json) {
  const out = [], seen = new Set();
  collect(json, 'playlistPanelVideoRenderer', (r) => {
    const id = r.videoId;
    const title = text(r.title);
    if (!id || !title || seen.has(id)) return;
    seen.add(id);
    const by = text(r.longBylineText) || text(r.shortBylineText) || '';
    const parts = by.split(' • ');
    out.push({ type: 'track', id, title, artist: parts[0] || '', album: parts.length > 2 ? parts[1] : null, duration: text(r.lengthText), thumbnail: thumbnail(r.thumbnail) });
  });
  return out;
}

function songs(json) {
  const out = [], seen = new Set();
  collect(json, 'musicResponsiveListItemRenderer', (r) => {
    const t = parseListItem(r);
    if (t && !seen.has(t.id)) { seen.add(t.id); out.push(t); }
  });
  return out;
}

A.parse = { sections, homeFeed, page, radio, songs, continuation, text, firstValue, collect };
})();
