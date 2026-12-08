(() => {
  const CACHE = 'stations-v1';
  const app = document.getElementById('app');
  const HEADPHONES = '<svg viewBox="0 0 24 24" fill="none" stroke="#d9a441" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/></svg>';
  const CROSS = '<svg class="cross" viewBox="0 0 56 56"><path d="M24 4h8v18h18v8H32v22h-8V30H6v-8h18z" fill="#d9a441"/></svg>';
  const PLAY = '<svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg>';
  const PAUSE = '<svg viewBox="0 0 24 24"><path d="M6 4h4.5v16H6zM13.5 4H18v16h-4.5z"/></svg>';

  let data, audio, wakeLock, current = null;
  const visited = new Set(JSON.parse(localStorage.getItem('visited') || '[]'));
  const saveVisited = () => localStorage.setItem('visited', JSON.stringify([...visited]));
  const fmt = s => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  async function init() {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
    try {
      data = await (await fetch('stations.json')).json();
    } catch (e) {
      app.innerHTML = '<p class="err center">Could not load the stations. Please check your connection.</p>';
      return;
    }
    document.title = data.title;
    window.addEventListener('popstate', route);
    route();
  }

  function route() {
    const id = parseInt(new URLSearchParams(location.search).get('s'), 10);
    const st = data.stations.find(s => s.id === id);
    stopAudio();
    st ? showStation(st) : showHome();
  }

  function go(url) { history.pushState({}, '', url); route(); window.scrollTo(0, 0); }

  function showHome() {
    app.innerHTML = `
      ${CROSS}
      <h1>${esc(data.title)}</h1>
      <p class="sub center">${esc(data.subtitle || '')}</p>
      <div class="hp">${HEADPHONES}<div>Put on your headphones. At each station, scan the code (or tap it below) and press play.</div></div>
      <button class="primary" id="begin">${visited.size ? 'Continue' : 'Begin'}</button>
      <ul class="list">${data.stations.map(s => `
        <li class="${visited.has(s.id) ? 'done' : ''}"><a href="?s=${s.id}" data-go>
          <span class="num">${visited.has(s.id) ? '✓' : s.id}</span>
          <span><div class="t">${esc(s.title)}</div><div class="b">${esc(s.blurb || '')}</div></span></a></li>`).join('')}
      </ul>
      <div class="row"><button id="dl">Save audio for offline</button></div>
      <div class="status" id="dlstatus"></div><div class="bar" id="dlbar" hidden><i></i></div>
      ${visited.size ? '<p class="center"><a href="#" id="reset" class="muted">Reset progress</a></p>' : ''}`;
    app.querySelectorAll('[data-go]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); go(a.getAttribute('href')); }));
    document.getElementById('begin').onclick = () => {
      const next = data.stations.find(s => !visited.has(s.id)) || data.stations[0];
      go('?s=' + next.id);
    };
    document.getElementById('dl').onclick = downloadAll;
    const r = document.getElementById('reset');
    if (r) r.onclick = e => { e.preventDefault(); visited.clear(); saveVisited(); showHome(); };
  }

  function showStation(st) {
    current = st;
    const idx = data.stations.indexOf(st);
    const next = data.stations[idx + 1], prev = data.stations[idx - 1];
    app.innerHTML = `
      <div class="top"><a href="./" id="home">‹ All stations</a><span class="muted">${idx + 1} of ${data.stations.length}</span></div>
      <div class="dots">${data.stations.map((s, i) => `<i class="${i <= idx ? 'on' : ''}"></i>`).join('')}</div>
      <div class="eyebrow">Station ${st.id}</div>
      <h2 class="center">${esc(st.title)}</h2>
      <p class="sub center">${esc(st.blurb || '')}</p>
      <div class="player">
        <button class="play" id="play" aria-label="Play">${PLAY}</button>
        <input type="range" id="seek" min="0" max="1000" value="0" aria-label="Position">
        <div class="times"><span id="cur">0:00</span><span id="dur">0:00</span></div>
        <div class="row"><button id="back">⟲ 15s</button><button id="restart">Restart</button></div>
      </div>
      <div class="status" id="status">${HEADPHONES.replace('<svg', '<svg style="width:18px;height:18px;vertical-align:-3px"')} Headphones on, then press play.</div>
      <div class="row" style="margin-top:22px">
        ${prev ? `<a class="btn" href="?s=${prev.id}" data-go>‹ Previous</a>` : ''}
        ${next ? `<a class="btn primary" href="?s=${next.id}" data-go>Next station ›</a>` : '<a class="btn primary" href="./" data-go>Finish</a>'}
      </div>`;
    app.querySelectorAll('[data-go]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); go(a.getAttribute('href')); }));
    document.getElementById('home').onclick = e => { e.preventDefault(); go('./'); };

    audio = new Audio();
    audio.preload = 'auto';
    audio.src = st.audio;
    const $ = id => document.getElementById(id);
    let dragging = false;
    audio.addEventListener('loadedmetadata', () => { $('dur').textContent = fmt(audio.duration); });
    audio.addEventListener('timeupdate', () => {
      if (!audio.duration) return;
      $('cur').textContent = fmt(audio.currentTime);
      if (!dragging) $('seek').value = (audio.currentTime / audio.duration) * 1000;
    });
    audio.addEventListener('play', () => { $('play').innerHTML = PAUSE; $('play').setAttribute('aria-label', 'Pause'); visited.add(st.id); saveVisited(); lockScreen(); setMedia(st); });
    audio.addEventListener('pause', () => { $('play').innerHTML = PLAY; $('play').setAttribute('aria-label', 'Play'); });
    audio.addEventListener('ended', () => {
      $('play').innerHTML = PLAY;
      $('status').textContent = next ? 'Finished. Walk to the next station when you are ready.' : 'That is the end of the journey. Thank you.';
    });
    audio.addEventListener('error', () => { $('status').innerHTML = '<span class="err">Could not load this audio. Check your connection or ask a team member for help.</span>'; });

    $('play').onclick = () => { audio.paused ? audio.play().catch(() => {}) : audio.pause(); };
    $('seek').addEventListener('input', () => { dragging = true; if (audio.duration) $('cur').textContent = fmt($('seek').value / 1000 * audio.duration); });
    $('seek').addEventListener('change', () => { if (audio.duration) audio.currentTime = $('seek').value / 1000 * audio.duration; dragging = false; });
    $('back').onclick = () => { audio.currentTime = Math.max(0, audio.currentTime - 15); };
    $('restart').onclick = () => { audio.currentTime = 0; audio.play().catch(() => {}); };
  }

  function stopAudio() {
    if (audio) { audio.pause(); audio.removeAttribute('src'); audio.load(); audio = null; }
    if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
  }

  async function lockScreen() {
    try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch (e) {}
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && audio && !audio.paused) lockScreen(); });

  function setMedia(st) {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({ title: st.title, artist: data.title, album: data.church || '' });
    navigator.mediaSession.setActionHandler('play', () => audio && audio.play());
    navigator.mediaSession.setActionHandler('pause', () => audio && audio.pause());
    navigator.mediaSession.setActionHandler('seekbackward', () => { if (audio) audio.currentTime = Math.max(0, audio.currentTime - 15); });
    navigator.mediaSession.setActionHandler('seekforward', () => { if (audio) audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 15); });
  }

  async function downloadAll() {
    const status = document.getElementById('dlstatus'), bar = document.getElementById('dlbar'), fill = bar.firstElementChild;
    if (!('caches' in window)) { status.textContent = 'Offline saving is not supported on this device.'; return; }
    bar.hidden = false; fill.style.width = '0';
    try {
      const cache = await caches.open(CACHE);
      let n = 0;
      for (const s of data.stations) {
        status.textContent = `Saving ${n + 1} of ${data.stations.length}…`;
        const res = await fetch(s.audio, { cache: 'reload' });
        if (!res.ok) throw new Error(res.status);
        await cache.put(new URL(s.audio, location.href).href, res);
        n++; fill.style.width = (n / data.stations.length * 100) + '%';
      }
      status.textContent = 'Saved. All stations will now play without internet.';
    } catch (e) {
      status.innerHTML = '<span class="err">Could not finish saving. Check your connection and try again.</span>';
    }
  }

  init();
})();
