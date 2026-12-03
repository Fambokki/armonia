'use strict';
// Client minimale per l'API interna di YouTube Music ("Innertube"), versione desktop.
// Stessa logica dell'app iOS (Innertube.swift). La configurazione dei client si aggiorna da
// clients.json nel repository GitHub, senza reinstallare l'app.

const P = require('./parse');

const REMOTE_CONFIG = 'https://raw.githubusercontent.com/Fambokki/armonia/main/clients.json';
const WEB_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';

let musicVersion = '1.20260707.12.00';
let playerClients = [
  {
    name: 'VISIONOS', version: '1.02', nameId: '101',
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
    extra: { deviceMake: 'Apple', deviceModel: 'RealityDevice17,1', osName: 'visionOS', osVersion: '26.5.23O471' },
  },
  {
    name: 'IOS', version: '21.26.4', nameId: '5',
    userAgent: 'com.google.ios.youtube/21.26.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)',
    extra: { deviceMake: 'Apple', deviceModel: 'iPhone16,2', osName: 'iPhone', osVersion: '18.3.2.22D82' },
  },
];

let configLoaded = null;
let visitorData = null;
const streamCache = new Map();   // chiave → { info, date }
const inflight = new Map();      // chiave → richiesta in corso (play e precaricamento non la ripetono)
const unplayable = new Map();    // videoId → { reason, date }

/** User-Agent da usare per scaricare l'audio, in base al client indicato nell'URL (parametro "c"). */
const userAgentByClient = new Map(playerClients.map((c) => [c.name, c.userAgent]));

function loadConfig() {
  if (!configLoaded) {
    configLoaded = (async () => {
      try {
        const r = await fetch(REMOTE_CONFIG, { cache: 'no-store', signal: AbortSignal.timeout(6000) });
        if (!r.ok) return;
        const obj = await r.json();
        if (obj.musicVersion) musicVersion = obj.musicVersion;
        const list = (obj.playerClients || []).filter((c) => c.name && c.version && c.userAgent && c.nameId != null)
          .map((c) => ({ ...c, nameId: String(c.nameId), extra: c.extra || {} }));
        if (list.length) {
          playerClients = list;
          for (const c of list) userAgentByClient.set(c.name, c.userAgent);
        }
      } catch { /* si usano i valori di riserva */ }
    })();
  }
  return configLoaded;
}

function musicContext() {
  const client = { clientName: 'WEB_REMIX', clientVersion: musicVersion, hl: 'it', gl: 'IT' };
  if (visitorData) client.visitorData = visitorData;
  return { client };
}

function musicHeaders() {
  return {
    'User-Agent': WEB_UA,
    Origin: 'https://music.youtube.com',
    Referer: 'https://music.youtube.com/',
    'X-YouTube-Client-Name': '67',
    'X-YouTube-Client-Version': musicVersion,
  };
}

async function post(url, body, headers) {
  const h = { 'Content-Type': 'application/json', 'Accept-Language': 'it-IT,it;q=0.9', ...headers };
  if (visitorData) h['X-Goog-Visitor-Id'] = visitorData;
  let r;
  try {
    r = await fetch(url, { method: 'POST', headers: h, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  } catch (e) {
    if (e && e.name === 'TimeoutError') throw new Error('YouTube Music non risponde. Riprova tra poco.');
    throw new Error('Nessuna connessione a YouTube Music. Controlla la connessione a internet e riprova.');
  }
  if (!r.ok) throw new Error(`Il server ha risposto con errore ${r.status}.`);
  const json = await r.json();
  if (!visitorData && json.responseContext && json.responseContext.visitorData) visitorData = json.responseContext.visitorData;
  return json;
}

const MUSIC = (ep) => `https://music.youtube.com/youtubei/v1/${ep}?prettyPrint=false`;

// MARK: - Contenuti

async function home(params) {
  await loadConfig();
  const body = { context: musicContext(), browseId: 'FEmusic_home' };
  if (params) body.params = params;
  return P.homeFeed(await post(MUSIC('browse'), body, musicHeaders()));
}

async function more(cont) {
  const body = { context: musicContext() };
  let url = MUSIC('browse');
  if (cont.kind === 'legacy') {
    const e = encodeURIComponent(cont.token);
    url += `&ctoken=${e}&continuation=${e}&type=next`;
  } else {
    body.continuation = cont.token;
  }
  const json = await post(url, body, musicHeaders());
  return { sections: P.sections(json, true), continuation: P.continuation(json) };
}

async function browse(target) {
  await loadConfig();
  const body = { context: musicContext(), browseId: target.browseId };
  if (target.params) body.params = target.params;
  return P.page(await post(MUSIC('browse'), body, musicHeaders()), target.title, target.browseId);
}

async function searchAll(query) {
  await loadConfig();
  const json = await post(MUSIC('search'), { context: musicContext(), query }, musicHeaders());
  let secs = P.sections(json, false);
  if (!secs.some((s) => s.items.length)) {
    const list = await searchSongs(query);
    secs = list.length ? [{ title: 'Brani', items: list, more: null, carousel: false, rows: 1 }] : [];
  }
  return secs;
}

async function searchSongs(query) {
  await loadConfig();
  const json = await post(MUSIC('search'), { context: musicContext(), query, params: 'EgWKAQIIAWoKEAkQBRAKEAMQBA==' }, musicHeaders());
  return P.songs(json);
}

async function suggestions(input) {
  try {
    const json = await post(MUSIC('music/get_search_suggestions'), { context: musicContext(), input }, musicHeaders());
    const out = [];
    P.collect(json, 'searchSuggestionRenderer', (r) => {
      const s = P.text(r.suggestion);
      if (s && !out.includes(s)) out.push(s);
    });
    return out.slice(0, 8);
  } catch { return []; }
}

async function radio(videoId) {
  const body = { context: musicContext(), videoId, playlistId: 'RDAMVM' + videoId, isAudioOnly: true, enablePersistentPlaylistPanel: true };
  return P.radio(await post(MUSIC('next'), body, musicHeaders()));
}

// MARK: - Audio

/** Verifica che il link risponda davvero (YouTube a volte dà il link ma poi risponde 403). */
async function probe(url, ua) {
  try {
    const r = await fetch(url, { headers: { Range: 'bytes=0-1', 'User-Agent': ua }, signal: AbortSignal.timeout(10000) });
    try { await r.arrayBuffer(); } catch { /* ignora */ }
    return r.status;
  } catch { return -1; }
}

const kbps = (f) => Math.round(((f.averageBitrate || f.bitrate || 0) / 1000));

/**
 * quality: 'high' = Opus (il migliore di YouTube, Chromium lo riproduce direttamente),
 *          'normal' = AAC 128, 'low' = il più leggero.
 */
function stream(videoId, quality = 'high') {
  const key = videoId + '-' + quality;
  const c = streamCache.get(key);
  if (c && Date.now() - c.date < 3600e3) return Promise.resolve(c.info);
  if (!inflight.has(key)) inflight.set(key, resolveStream(videoId, key, quality).finally(() => inflight.delete(key)));
  return inflight.get(key);
}

async function resolveStream(videoId, key, quality) {
  const bad = unplayable.get(videoId);
  if (bad && Date.now() - bad.date < 15 * 60e3) throw new Error('Brano non riproducibile: ' + bad.reason);
  await loadConfig();

  const reasons = [];
  let offline = true; // se tutti i tentativi falliscono per la rete, il brano non va segnato come bloccato
  for (const cl of playerClients) {
    const client = { clientName: cl.name, clientVersion: cl.version, hl: 'it', gl: 'IT', ...cl.extra };
    if (visitorData) client.visitorData = visitorData;
    let json;
    try {
      json = await post('https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
        { context: { client }, videoId, contentCheckOk: true, racyCheckOk: true },
        { 'User-Agent': cl.userAgent, 'X-YouTube-Client-Name': cl.nameId, 'X-YouTube-Client-Version': cl.version, Origin: 'https://www.youtube.com' });
    } catch (e) { reasons.push(`${cl.name}: ${e.message}`); continue; }
    offline = false;

    const ps = json.playabilityStatus || {};
    if (ps.status !== 'OK') { reasons.push(`${cl.name}: ${ps.reason || ps.status || '?'}`); continue; }
    const sd = json.streamingData;
    if (!sd) { reasons.push(`${cl.name}: nessun flusso`); continue; }

    const audio = (sd.adaptiveFormats || []).filter((f) => (f.mimeType || '').startsWith('audio/') && f.url);
    const opus = audio.filter((f) => f.mimeType.includes('opus')).sort((a, b) => b.bitrate - a.bitrate);
    const aac = audio.filter((f) => f.mimeType.startsWith('audio/mp4')).sort((a, b) => b.bitrate - a.bitrate);
    let ordered;
    if (quality === 'low') ordered = [...aac, ...opus].sort((a, b) => a.bitrate - b.bitrate);
    else if (quality === 'normal') ordered = [...aac, ...opus];
    else ordered = [...opus, ...aac];
    if (!ordered.length) { reasons.push(`${cl.name}: flusso protetto`); continue; }

    const codes = [];
    for (const f of ordered.slice(0, 3)) {
      const code = await probe(f.url, cl.userAgent);
      if (code === 200 || code === 206) {
        const isOpus = f.mimeType.includes('opus');
        const info = {
          url: f.url, userAgent: cl.userAgent, client: cl.name,
          label: `${isOpus ? 'Opus' : 'AAC'} ${kbps(f)} kbps`,
          duration: f.approxDurationMs ? Number(f.approxDurationMs) / 1000 : null,
        };
        streamCache.set(key, { info, date: Date.now() });
        if (streamCache.size > 300) streamCache.delete(streamCache.keys().next().value);
        return info;
      }
      codes.push(code < 0 ? 'rete' : code);
    }
    reasons.push(`${cl.name}: audio rifiutato (${codes.join(',')})`);
  }
  if (offline) throw new Error('Nessuna connessione a YouTube Music. Controlla la connessione a internet e riprova.');
  const reason = reasons.join(' · ') || 'nessun client disponibile';
  unplayable.set(videoId, { reason, date: Date.now() });
  throw new Error('Brano non riproducibile: ' + reason);
}

module.exports = { home, more, browse, searchAll, searchSongs, suggestions, radio, stream, userAgentByClient, loadConfig };
