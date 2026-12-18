(() => {
  // ---------- Themes ----------
  // To add a landscape version of a wallpaper, add:  wide: 'images/rose-wide.webp'
  const THEMES = [
    { id: 'rose',     name: 'Vintage Rose',  img: 'images/rose.webp' },
    { id: 'galaxy',   name: 'Pink Galaxy',   img: 'images/galaxy.webp' },
    { id: 'picnic',   name: 'Picnic Pink',   img: 'images/picnic.webp' },
    { id: 'retro',    name: 'Street Retro',  img: 'images/retro.webp' },
    { id: 'midnight', name: 'Midnight Blue', img: 'images/midnight.webp' },
  ];

  // ---------- Saved settings ----------
  const KEY = 'wallpaper-clock';
  const loadSaved = () => {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
  };
  const state = { theme: 'rose', hour24: false, seconds: true, alarms: [], ...loadSaved() };
  if (!Array.isArray(state.alarms)) state.alarms = [];
  if (!THEMES.some(t => t.id === state.theme)) state.theme = 'rose';
  const save = () => {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage blocked */ }
  };

  const $ = id => document.getElementById(id);

  // ---------- Build wallpapers and theme buttons ----------
  THEMES.forEach(t => {
    const wp = document.createElement('div');
    wp.className = 'wp';
    wp.dataset.id = t.id;
    wp.style.setProperty('--img', `url(${t.img})`);
    wp.style.setProperty('--img-wide', `url(${t.wide || t.img})`);
    $('wallpapers').append(wp);

    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'thumb';
    b.dataset.id = t.id;
    b.title = t.name;
    b.setAttribute('aria-label', t.name);
    b.style.backgroundImage = `url(${t.img})`;
    b.addEventListener('click', () => setTheme(t.id));
    $('themes').append(b);
  });

  function setTheme(id) {
    state.theme = id;
    document.body.dataset.theme = id;
    document.querySelectorAll('.wp').forEach(w => w.classList.toggle('on', w.dataset.id === id));
    document.querySelectorAll('.thumb').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === id));
    $('themeName').textContent = THEMES.find(t => t.id === id).name;
    save();
  }

  // ---------- Clock ----------
  const dateFmt = new Intl.DateTimeFormat(undefined, {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });
  const pad = n => String(n).padStart(2, '0');
  const cell = ch => `<span class="${/\d/.test(ch) ? 'd' : 'c'}">${ch}</span>`;
  const greeting = h =>
    h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : h < 21 ? 'Good evening' : 'Good night';

  let timer;
  let lastMinute = -1;

  function tick() {
    clearTimeout(timer);
    const now = new Date();
    const hours24 = now.getHours();
    const m = now.getMinutes();
    const s = now.getSeconds();
    const h = state.hour24 ? hours24 : (hours24 % 12 || 12);

    const parts = [pad(h), pad(m)];
    if (state.seconds) parts.push(pad(s));
    const el = $('time');
    el.innerHTML =
      parts.join(':').split('').map(cell).join('') +
      (state.hour24 ? '' : `<span class="ampm">${hours24 >= 12 ? 'PM' : 'AM'}</span>`);
    el.classList.toggle('off', s % 2 === 1);

    // Text, date and screen-reader label only change once a minute
    const minuteKey = hours24 * 60 + m;
    if (minuteKey !== lastMinute) {
      lastMinute = minuteKey;
      el.setAttribute('aria-label',
        now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', hour12: !state.hour24 }));
      $('greeting').textContent = greeting(hours24);
      $('date').textContent = dateFmt.format(now);
    }

    checkAlarms(now);

    // Wait until the next real second so the display never drifts
    timer = setTimeout(tick, 1000 - now.getMilliseconds());
  }

  // ---------- Toggles ----------
  [['fmt', 'hour24'], ['secs', 'seconds']].forEach(([id, key]) => {
    const btn = $(id);
    const sync = () => btn.setAttribute('aria-pressed', String(state[key]));
    sync();
    btn.addEventListener('click', () => {
      state[key] = !state[key];
      sync(); save();
      lastMinute = -1;
      renderAlarms();
      tick();
    });
  });

  // ---------- Full screen ----------
  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.();
  };
  if (document.fullscreenEnabled) $('fs').addEventListener('click', toggleFullscreen);
  else $('fs').hidden = true;

  // Hide the dock after a few idle seconds while in full screen
  let idleTimer;
  const wake = () => {
    document.body.classList.remove('idle');
    clearTimeout(idleTimer);
    if (document.fullscreenElement) {
      idleTimer = setTimeout(() => document.body.classList.add('idle'), 3500);
    }
  };
  ['pointermove', 'pointerdown', 'keydown'].forEach(e => addEventListener(e, wake));
  document.addEventListener('fullscreenchange', wake);

  // ---------- Keyboard shortcuts ----------
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest?.('input, textarea')) return; // don't hijack typing
    const i = THEMES.findIndex(t => t.id === state.theme);
    const key = e.key.toLowerCase();
    if (e.key === 'ArrowRight') setTheme(THEMES[(i + 1) % THEMES.length].id);
    else if (e.key === 'ArrowLeft') setTheme(THEMES[(i - 1 + THEMES.length) % THEMES.length].id);
    else if (key === 'f') toggleFullscreen();
    else if (key === 't') $('fmt').click();
  });

  // Timers slow down in background tabs, so refresh as soon as the tab returns
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });

  // ---------- Tabs ----------
  const tabs = document.querySelectorAll('.tabs button');
  tabs.forEach(t => t.addEventListener('click', () => {
    tabs.forEach(o => {
      o.setAttribute('aria-pressed', String(o === t));
      $('view-' + o.dataset.view).hidden = o !== t;
    });
  }));

  // ---------- Alarm sound (Web Audio, no file needed) ----------
  let audio, beepTimer, ringStop;
  const getAudio = () => {
    try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch { /* no audio */ }
    return audio;
  };
  addEventListener('pointerdown', getAudio, { once: true }); // browsers need one click before sound
  const beep = () => {
    if (!audio) return;
    [0, .3].forEach(d => {
      const t = audio.currentTime + d;
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = 'square'; o.frequency.value = 880;
      g.gain.setValueAtTime(.0001, t);
      g.gain.exponentialRampToValueAtTime(.2, t + .02);
      g.gain.exponentialRampToValueAtTime(.0001, t + .2);
      o.connect(g).connect(audio.destination);
      o.start(t); o.stop(t + .25);
    });
  };

  // ---------- Alarms ----------
  const fired = new Set();
  let ringing = false, snoozeUntil = 0, lastLabel = '';

  const fmtAlarm = hhmm => {
    const [h, m] = hhmm.split(':').map(Number);
    return new Date(2000, 0, 1, h, m)
      .toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', hour12: !state.hour24 });
  };
  const saveAlarms = () => { save(); renderAlarms(); };

  function renderAlarms() {
    const list = $('alarmList');
    list.innerHTML = '';
    if (!state.alarms.length) {
      list.innerHTML = '<li class="empty">No alarms yet. Pick a time and add one.</li>';
      return;
    }
    [...state.alarms].sort((a, b) => a.time.localeCompare(b.time)).forEach(a => {
      const li = document.createElement('li');
      li.className = a.on ? '' : 'dim';
      li.innerHTML = '<div><b></b><span></span></div>' +
        '<button type="button" class="sw" role="switch"></button>' +
        '<button type="button" class="del" aria-label="Delete alarm">\u2715</button>';
      li.querySelector('b').textContent = fmtAlarm(a.time);
      li.querySelector('span').textContent = [a.label, a.daily ? 'Every day' : 'Once'].filter(Boolean).join(', ');
      const toggle = li.querySelector('.sw');
      toggle.setAttribute('aria-checked', String(a.on));
      toggle.setAttribute('aria-label', 'Alarm ' + fmtAlarm(a.time));
      toggle.onclick = () => { a.on = !a.on; saveAlarms(); };
      li.querySelector('.del').onclick = () => {
        state.alarms = state.alarms.filter(x => x.id !== a.id);
        saveAlarms();
      };
      list.append(li);
    });
  }

  $('alarmForm').addEventListener('submit', e => {
    e.preventDefault();
    const time = $('alarmTime').value;
    if (!time) return;
    state.alarms.push({
      id: Date.now(), time, on: true,
      label: $('alarmLabel').value.trim(), daily: $('alarmDaily').checked,
    });
    $('alarmLabel').value = '';
    getAudio(); // this click lets the browser play sound later
    saveAlarms();
  });

  function ring(label) {
    if (ringing) return;
    ringing = true;
    $('ringTime').textContent = new Date()
      .toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', hour12: !state.hour24 });
    $('ringTitle').textContent = label || 'Alarm';
    $('ring').hidden = false;
    $('stopAlarm').focus();
    getAudio(); beep();
    beepTimer = setInterval(beep, 1000);
    ringStop = setTimeout(stopRing, 60000); // gives up after a minute
  }
  function stopRing() {
    ringing = false;
    clearInterval(beepTimer); clearTimeout(ringStop);
    $('ring').hidden = true;
  }
  $('stopAlarm').onclick = stopRing;
  $('snooze').onclick = () => { stopRing(); snoozeUntil = Date.now() + 5 * 60000; };

  function checkAlarms(now) {
    const hhmm = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
    state.alarms.forEach(a => {
      const k = `${a.id}|${now.toDateString()}|${hhmm}`;
      if (a.on && a.time === hhmm && !fired.has(k)) {
        fired.add(k);
        lastLabel = a.label;
        ring(a.label);
        if (!a.daily) { a.on = false; saveAlarms(); } // one-time alarms switch themselves off
      }
    });
    if (snoozeUntil && Date.now() >= snoozeUntil) { snoozeUntil = 0; ring(lastLabel); }
  }

  // ---------- Stopwatch ----------
  const watch = { running: false, start: 0, base: 0, laps: [], raf: 0 };
  const elapsed = () => watch.base + (watch.running ? performance.now() - watch.start : 0);
  const fmtWatch = ms => {
    const cs = Math.floor(ms / 10) % 100, s = Math.floor(ms / 1000) % 60;
    const m = Math.floor(ms / 60000) % 60, h = Math.floor(ms / 3600000);
    return (h ? h + ':' : '') + `${pad(m)}:${pad(s)}.${pad(cs)}`;
  };
  function drawWatch() {
    $('swTime').innerHTML = fmtWatch(elapsed()).split('').map(cell).join('');
    if (watch.running) watch.raf = requestAnimationFrame(drawWatch);
  }
  function renderWatchUI() {
    $('swStart').textContent = watch.running ? 'Pause' : watch.base ? 'Resume' : 'Start';
    $('swLap').disabled = !watch.running;
    $('swReset').disabled = !watch.running && !watch.base;
  }
  function renderLaps() {
    $('lapList').innerHTML = watch.laps.map(l =>
      `<li><span>Lap ${l.n}</span><span>${fmtWatch(l.split)}</span><span>${fmtWatch(l.total)}</span></li>`).join('');
  }
  $('swStart').onclick = () => {
    if (watch.running) {
      watch.base = elapsed();
      watch.running = false;
      cancelAnimationFrame(watch.raf);
    } else {
      watch.start = performance.now();
      watch.running = true;
    }
    drawWatch(); renderWatchUI();
  };
  $('swLap').onclick = () => {
    const total = elapsed();
    const prev = watch.laps.length ? watch.laps[0].total : 0;
    watch.laps.unshift({ n: watch.laps.length + 1, split: total - prev, total });
    renderLaps();
  };
  $('swReset').onclick = () => {
    watch.running = false;
    cancelAnimationFrame(watch.raf);
    watch.base = 0; watch.laps = [];
    drawWatch(); renderLaps(); renderWatchUI();
  };

  // ---------- Start ----------
  setTheme(state.theme);
  renderAlarms(); drawWatch(); renderWatchUI();
  tick();
})();
