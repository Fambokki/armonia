'use strict';
// Importa playlist da Spotify: accesso con Exportify (nessun limite), link pubblico o file CSV.
(() => {
  const S = A.store;
  const esc = A.esc;
  const I = A.icon;

  // MARK: - Lettura dei CSV (Exportify e simili, in qualsiasi lingua)

  const TITLE_HEADERS = new Set([
    'track name', 'name', 'title', 'titolo', 'nome della traccia', 'track-name', 'nombre de la canción',
    'nom du titre', 'nome da faixa', 'nummernaam', 'låtens namn', 'parça adı', 'όνομα κομματιού',
    'トラック名', '歌名', '曲目名称', '曲目名稱', 'اسم الأغنية',
  ]);
  const ARTIST_HEADERS = new Set([
    'artist name(s)', 'artist', 'artists', 'artista', 'artisti', "nome dell'artista", 'künstlername(n)',
    'nombre(s) del artista', "nom(s) de l'artiste", 'nome(s) do artista', 'naam van artiest',
    'artistens namn', 'sanatçı adı', 'όνομα/τα καλλιτέχνη', 'アーティスト名', 'artist 名', '艺人名称',
    '藝人名稱', 'أسماء الفنانين',
  ]);

  function csvRows(text) {
    const rows = [];
    let row = [], field = '', q = false;
    text = text.replace(/\r\n?/g, '\n').replace(/^﻿/, '');
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
        else field += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
      else field += c;
    }
    if (field || row.length) { row.push(field); rows.push(row); }
    return rows.filter((r) => !(r.length === 1 && !r[0]));
  }

  A.parseSpotifyCSV = (text) => {
    const rows = csvRows(text);
    if (!rows.length) return [];
    const header = rows[0].map((h) => h.trim().toLowerCase());
    let ti = header.findIndex((h) => TITLE_HEADERS.has(h));
    let ai = header.findIndex((h) => ARTIST_HEADERS.has(h) || h.startsWith('artist name'));
    // Riserva: Exportify mette sempre URI, titolo, URI artisti, nomi artisti nelle prime colonne.
    if (ti < 0 && rows[1] && /^spotify:/.test(rows[1][0] || '') && rows[1].length > 3) { ti = 1; ai = 3; }
    if (ti < 0) return [];
    return rows.slice(1)
      .filter((r) => r[ti] && r[ti].trim())
      .map((r) => ({ title: r[ti].trim(), artist: (ai >= 0 && r[ai] ? r[ai] : '').replace(/;/g, ', ').trim() }));
  };

  // MARK: - Abbinamento su YouTube Music

  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/\(.*?\)|\[.*?\]|- .*remaster.*$/g, '').replace(/[^a-z0-9Ѐ-ӿ぀-鿿]+/g, ' ').trim();

  /** Tra i risultati sceglie quello col titolo e l'artista più simili; altrimenti il primo. */
  function best(song, list) {
    if (!list || !list.length) return null;
    const t = norm(song.title), a = norm(song.artist.split(',')[0]);
    let top = list[0], score = -1;
    for (const r of list.slice(0, 5)) {
      const rt = norm(r.title), ra = norm(r.artist);
      let s = 0;
      if (rt === t) s += 3; else if (rt.includes(t) || t.includes(rt)) s += 2;
      if (a && (ra.includes(a) || a.includes(ra))) s += 2;
      if (s > score) { score = s; top = r; }
    }
    return top;
  }

  async function find(song) {
    const artist = song.artist.split(',')[0].trim();
    for (let attempt = 0; attempt < 2; attempt++) {
      try { return best(song, await A.api('searchSongs', `${song.title} ${artist}`.trim())); }
      catch { await new Promise((r) => setTimeout(r, 800)); }
    }
    return null;
  }

  /** Cerca i brani 6 alla volta e restituisce gli abbinamenti nell'ordine originale. */
  async function match(songs, progress, alive) {
    const out = new Array(songs.length).fill(null);
    let next = 0, done = 0;
    const worker = async () => {
      while (next < songs.length && alive()) {
        const i = next++;
        out[i] = await find(songs[i]);
        progress(++done);
      }
    };
    await Promise.all(Array.from({ length: Math.min(6, songs.length) }, worker));
    return out;
  }

  // MARK: - Finestra di importazione

  let onExportify = null;
  if (window.armonia && window.armonia.onExportify) window.armonia.onExportify((r) => onExportify && onExportify(r));

  A.openSpotifyImport = () => {
    let alive = true;
    const sh = A.sheet({ title: 'Importa da Spotify', wide: true, left: { label: 'Chiudi' }, onClose: () => { alive = false; onExportify = null; } });
    {
      const m = sh.el;
      const isOpen = () => alive && sh.isOpen();
      const finish = () => sh.close();

      // Passo 1: scelta della fonte
      const choose = (error = '', waiting = false) => {
        m.innerHTML = `<p>Armonia cerca ogni brano su YouTube Music e crea una playlist nella tua libreria.</p>
          <div class="imp-opt main">
            <div class="imp-t">Accedi a Spotify <span class="tag">Consigliato · nessun limite di brani</span></div>
            <div class="d">Si apre Exportify in una finestra: accedi con il tuo account Spotify e premi <b>Export</b> accanto alla playlist. Funziona anche con "Brani che ti piacciono" di Spotify e con le playlist private. Armonia riceve l'elenco da sola.</div>
            <button class="gbtn glass tinted interactive" data-exp><span>${waiting ? 'In attesa della playlist…' : 'Apri Exportify'}</span></button>
          </div>
          <div class="imp-opt">
            <div class="imp-t">Incolla un link <span class="tag">Solo playlist pubbliche · circa 100 brani</span></div>
            <div class="d">In Spotify: <b>···</b> sulla playlist → Condividi → Copia link.</div>
            <div class="imp-row"><input type="text" placeholder="https://open.spotify.com/playlist/…" spellcheck="false" data-link>
              <button class="gbtn glass interactive" data-go-link style="flex:none;height:40px;margin:0;padding:0 18px"><span>Importa</span></button></div>
          </div>
          <div class="imp-opt drop" data-drop>
            <div class="imp-t">Da file CSV</div>
            <div class="d">Hai già esportato una playlist (per esempio da exportify.app)? Trascina qui il file .csv oppure sceglilo.</div>
            <button class="gbtn glass interactive" data-file><span>Scegli file</span></button><input type="file" accept=".csv,text/csv" hidden>
          </div>
          ${error ? `<div class="imp-err">${esc(error)}</div>` : ''}`;

        { const x = m.querySelector('[data-x]'); if (x) x.onclick = finish; }
        m.querySelector('[data-exp]').onclick = () => {
          if (!window.armonia) return;
          onExportify = (r) => {
            if (!isOpen()) return;
            if (r.text) { const songs = A.parseSpotifyCSV(r.text); songs.length ? start(r.name, songs) : choose('Nel file ricevuto non ho trovato titoli e artisti.'); }
            else if (r.error) choose(r.error);
            else if (r.closed) { const b = m.querySelector('[data-exp]'); if (b) b.innerHTML = '<span>Apri Exportify</span>'; }
          };
          Promise.resolve(window.armonia.openExportify()).catch((e) => { if (isOpen()) choose('Non riesco ad aprire Exportify: ' + A.errText(e)); });
          m.querySelector('[data-exp]').innerHTML = '<span>In attesa della playlist…</span>';
        };
        const link = m.querySelector('[data-link]');
        const goLink = async () => {
          const l = link.value.trim();
          if (!l) { link.focus(); return; }
          m.querySelector('[data-go-link]').textContent = 'Lettura…';
          try {
            const r = await A.api('spotifyLink', l);
            if (isOpen()) start(r.name, r.songs, r.partial);
          } catch (e) {
            if (isOpen()) choose(A.errText(e));
          }
        };
        m.querySelector('[data-go-link]').onclick = goLink;
        link.addEventListener('keydown', (e) => { if (e.key === 'Enter') goLink(); });
        if (!error) setTimeout(() => link.focus(), 30);

        const fileInput = m.querySelector('input[type=file]');
        m.querySelector('[data-file]').onclick = () => fileInput.click();
        const readFile = (f) => {
          if (!f) return;
          const rd = new FileReader();
          rd.onload = () => {
            const songs = A.parseSpotifyCSV(String(rd.result || ''));
            if (!songs.length) { choose('Nel file non ho trovato le colonne "Track Name" e "Artist Name(s)".'); return; }
            start(f.name.replace(/\.csv$/i, '').replace(/_/g, ' '), songs);
          };
          rd.readAsText(f);
        };
        fileInput.onchange = () => readFile(fileInput.files[0]);
        const drop = m.querySelector('[data-drop]');
        drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
        drop.addEventListener('dragleave', () => drop.classList.remove('over'));
        drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); readFile(e.dataTransfer.files[0]); });
      };

      // Passo 2: ricerca su YouTube Music
      const start = async (name, songs, partial = false) => {
        onExportify = null;
        m.innerHTML = `<h2>Cerco i brani su YouTube Music…</h2>
          <div class="d" style="margin-bottom:14px">${esc(name)} · ${songs.length} ${songs.length === 1 ? 'brano' : 'brani'}</div>
          <div class="imp-bar"><div></div></div><div class="imp-count">0 di ${songs.length}</div>
          ${songs.length > 200 ? '<div class="d" style="margin-top:10px">Playlist lunga: ci vorrà qualche minuto. Puoi continuare ad ascoltare musica nel frattempo.</div>' : ''}
          <div class="btn-row" style="margin-top:20px;max-width:none"><button class="gbtn glass interactive" data-x><span>Annulla</span></button></div>`;
        { const x = m.querySelector('[data-x]'); if (x) x.onclick = finish; }
        const bar = m.querySelector('.imp-bar div'), count = m.querySelector('.imp-count');
        const matches = await match(songs, (done) => {
          bar.style.width = (done / songs.length * 100) + '%';
          count.textContent = `${done} di ${songs.length}`;
        }, isOpen);
        if (isOpen()) review(name, songs, matches, partial);
      };

      // Passo 3: controllo e creazione
      const review = (name, songs, matches, partial) => {
        const seen = new Set();
        const found = matches.filter((t) => t && !seen.has(t.id) && seen.add(t.id));
        const missing = songs.filter((_, i) => !matches[i]);
        const isLiked = /^(liked songs|brani che ti piacciono)$/i.test(name.trim());
        m.innerHTML = `<h2>Trovati ${songs.length - missing.length} brani su ${songs.length}</h2>
          ${partial ? '<div class="imp-err" style="margin:0 0 14px">Dal link Spotify mostra solo i primi 100 brani. Per la playlist completa usa "Accedi a Spotify".</div>' : ''}
          <div class="form-head">Nome della playlist</div>
          <div class="form"><div class="frow"><input type="text" maxlength="100" value="${esc(isLiked ? 'Preferiti (Spotify)' : name)}"></div></div>
          <div class="imp-list">
            ${missing.length ? `<div class="qlabel">Non trovati (${missing.length})</div>${missing.map((s) => `<div class="imp-miss"><div class="t">${esc(s.title)}</div><div class="s">${esc(s.artist)}</div></div>`).join('')}` : ''}
            <div class="qlabel">Abbinamenti</div>
            ${songs.map((s, i) => (matches[i] ? `<div class="trk">${A.coverHTML(matches[i].thumbnail, '', 80)}<div class="meta"><div class="t">${esc(matches[i].title)} <span class="muted">· ${esc(matches[i].artist)}</span></div><div class="s">Spotify: ${esc(s.title)} – ${esc(s.artist)}</div></div></div>` : '')).join('')}
          </div>
          <div class="btn-row" style="margin-top:18px;max-width:none">
            <button class="gbtn glass interactive" data-x><span>Annulla</span></button>
            <button class="gbtn glass interactive" data-like ${found.length ? '' : 'disabled'}><span>Aggiungi ai Preferiti</span></button>
            <button class="gbtn glass tinted interactive" data-ok ${found.length ? '' : 'disabled'}><span>Crea playlist</span></button></div>`;
        const input = m.querySelector('input');
        { const x = m.querySelector('[data-x]'); if (x) x.onclick = finish; }
        m.querySelector('[data-ok]').onclick = () => {
          const p = S.createPlaylist(input.value.trim() || 'Da Spotify', found);
          finish();
          A.toast(`Creata ${p.name} con ${found.length} brani`);
          A.go('#/list/' + p.id);
        };
        m.querySelector('[data-like]').onclick = () => {
          const n = S.likeMany(found);
          finish();
          A.toast(n ? `${n} brani aggiunti ai Preferiti` : 'Erano già tutti nei Preferiti');
          A.go('#/list/liked');
        };
      };

      choose();
    }
  };
})();
