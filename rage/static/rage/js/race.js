(function () {
  const ds = document.body.dataset || {};
  const stateUrl = ds.stateUrl;
  const startUrl = ds.startUrl;
  const hostKey = ds.hostKey || '';

  const racersEl = document.getElementById('racers');
  const timerEl = document.getElementById('timer');
  const emptyEl = document.getElementById('race-empty');
  const overlay = document.getElementById('winner-overlay');
  const winnerAvatar = document.getElementById('winner-avatar');
  const winnerName = document.getElementById('winner-name');
  const winnerLevel = document.getElementById('winner-level');
  const startButtons = Array.from(document.querySelectorAll('#start-round, #start-round-overlay'));

  let roomStatus = 'waiting';
  let deadline = 0;
  let firstLoad = true;
  let busy = false;
  let starting = false;
  const racerEls = new Map();

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text == null ? '' : String(text);
    return div.innerHTML;
  }

  function createRacer(player, mode, index) {
    const div = document.createElement('div');
    let cls = 'racer';
    if (mode === 'new') cls += ' racer-new';
    if (mode === 'intro') {
      cls += ' racer-enter';
      div.style.animationDelay = (index * 0.08) + 's';
    }
    div.className = cls;
    div.dataset.playerId = player.id;
    div.innerHTML =
      '<span class="racer-avatar">' + escapeHtml(player.avatar || '🐱') + '</span>' +
      '<span class="name">' + escapeHtml(player.name) + '</span>' +
      '<div class="bar-container"><div class="bar"></div></div>' +
      '<span class="level">0</span>';

    if (mode) {
      const delay = mode === 'intro' ? index * 80 : 0;
      setTimeout(() => {
        div.classList.remove('racer-new', 'racer-enter');
        div.style.animationDelay = '';
      }, 1600 + delay);
    }
    return div;
  }

  function renderRacers(players, status, winnerId) {
    const ids = new Set();
    const order = [];

    players.forEach(p => {
      const id = String(p.id);
      ids.add(id);

      let el = racerEls.get(id);
      if (!el) {
        el = createRacer(p, firstLoad ? 'intro' : 'new', order.length);
        racerEls.set(id, el);
      }

      el.querySelector('.racer-avatar').textContent = p.avatar || '🐱';
      el.querySelector('.name').textContent = p.name;

      const rawLevel = status === 'active' ? (p.current_level || 0) : (p.peak_level || 0);
      const level = Math.max(0, Math.min(100, rawLevel));
      el.querySelector('.bar').style.width = level + '%';
      el.querySelector('.level').textContent = level;

      const isLeader = status === 'finished' && winnerId != null && String(p.id) === String(winnerId);
      el.classList.toggle('racer-leader', isLeader);
      el.classList.toggle('racer-offline', status === 'active' && !p.is_mic_alive);
      order.push(el);
    });

    racerEls.forEach((el, id) => {
      if (!ids.has(id)) {
        el.remove();
        racerEls.delete(id);
      }
    });

    order.forEach((el, idx) => {
      if (racersEl.children[idx] !== el) {
        racersEl.insertBefore(el, racersEl.children[idx] || null);
      }
    });

    while (racersEl.children.length > order.length) {
      racersEl.removeChild(racersEl.lastElementChild);
    }

    if (emptyEl) emptyEl.hidden = players.length > 0;
  }

  function formatTime(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  function updateTimer() {
    if (!timerEl) return;
    if (roomStatus === 'active') {
      const remain = Math.max(0, deadline - Date.now());
      timerEl.textContent = formatTime(Math.ceil(remain / 1000));
    } else if (roomStatus === 'finished') {
      timerEl.textContent = 'ФІНІШ';
    } else {
      timerEl.textContent = 'ОЧІКУВАННЯ СТАРТУ';
    }
  }

  function updateWinner(data) {
    if (!overlay) return;
    if (roomStatus === 'finished' && data.winner) {
      const w = data.winner;
      if (winnerAvatar) winnerAvatar.textContent = w.avatar || '🐱';
      if (winnerName) winnerName.textContent = w.name;
      if (winnerLevel) winnerLevel.textContent = 'Максимальна гучність: ' + (w.peak_level || 0);
      overlay.hidden = false;
    } else {
      overlay.hidden = true;
    }
  }

  function updateStartButtons() {
    if (!startButtons.length || starting) return;
    startButtons.forEach(btn => {
      if (roomStatus === 'active') {
        btn.disabled = true;
        btn.textContent = 'Гра триває...';
      } else if (roomStatus === 'finished') {
        btn.disabled = false;
        btn.textContent = 'Грати ще раз';
      } else {
        btn.disabled = false;
        btn.textContent = 'Почати гру';
      }
    });
  }

  function applyState(data) {
    roomStatus = data.status || 'waiting';
    if (roomStatus === 'active') {
      deadline = Date.now() + (data.remaining_ms || 0);
    } else {
      deadline = 0;
    }

    renderRacers(data.players || [], roomStatus, data.winner ? data.winner.id : null);
    updateWinner(data);
    updateTimer();
    updateStartButtons();
    firstLoad = false;
  }

  async function fetchState() {
    if (busy) return;
    busy = true;
    try {
      const res = await fetch(stateUrl, { cache: 'no-store' });
      if (res.ok) {
        applyState(await res.json());
      }
    } catch (e) {
      // ignore
    } finally {
      busy = false;
    }
  }

  async function startGame() {
    if (starting || roomStatus === 'active') return;
    starting = true;
    startButtons.forEach(btn => { btn.disabled = true; });
    try {
      const res = await fetch(startUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: hostKey, duration: 10 })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.status === 'ok') {
        if (data.state) applyState(data.state);
      } else if (data.state) {
        applyState(data.state);
      } else {
        alert('Не вдалося почати гру: ' + (data.message || 'спробуйте ще раз'));
      }
    } catch (e) {
      alert('Помилка мережі. Спробуйте ще раз.');
    } finally {
      starting = false;
      updateStartButtons();
      fetchState();
    }
  }

  startButtons.forEach(btn => btn.addEventListener('click', startGame));

  setInterval(fetchState, 300);
  setInterval(updateTimer, 100);
  fetchState();
})();
