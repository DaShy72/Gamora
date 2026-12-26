(function () {
  const ds = document.body.dataset || {};
  const stateUrl = ds.stateUrl;
  const startUrl = ds.startUrl;
  const raceUrl = ds.raceUrl;
  const hostKey = ds.hostKey || '';

  const playersEl = document.getElementById('lobby-players');
  const countEl = document.getElementById('lobby-count');
  const statusEl = document.getElementById('lobby-status');
  const startBtn = document.getElementById('start-round');
  const winnerEl = document.getElementById('lobby-winner');

  const STATUS_TEXT = {
    waiting: 'Очікування',
    active: 'Гра триває',
    finished: 'Гра завершена'
  };

  let roomStatus = 'waiting';
  let busy = false;
  let starting = false;
  let lastPlayersSig = '';

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text == null ? '' : String(text);
    return div.innerHTML;
  }

  function renderPlayers(players) {
    if (countEl) countEl.textContent = 'Гравців: ' + players.length;
    const sig = JSON.stringify(players.map(p => [p.id, p.name, p.avatar, p.peak_level]));
    if (sig === lastPlayersSig) return;
    lastPlayersSig = sig;

    if (!playersEl) return;
    if (!players.length) {
      playersEl.innerHTML = '<p class="empty">Ще ніхто не приєднався</p>';
      return;
    }
    playersEl.innerHTML = players.map(p => (
      '<div class="player-row">' +
        '<span class="player-avatar">' + escapeHtml(p.avatar || '🐱') + '</span>' +
        '<span class="player-name">' + escapeHtml(p.name) + '</span>' +
        '<span class="level">' + (p.peak_level || 0) + '</span>' +
      '</div>'
    )).join('');
  }

  function updateStartButton() {
    if (!startBtn || starting) return;
    if (roomStatus === 'active') {
      startBtn.disabled = true;
      startBtn.textContent = 'Гра триває...';
    } else if (roomStatus === 'finished') {
      startBtn.disabled = false;
      startBtn.textContent = 'Грати ще раз';
    } else {
      startBtn.disabled = false;
      startBtn.textContent = 'Почати гру';
    }
  }

  function applyState(data) {
    roomStatus = data.status || 'waiting';

    if (statusEl) {
      statusEl.textContent = STATUS_TEXT[roomStatus] || roomStatus;
      statusEl.className = 'status-pill status-' + roomStatus;
    }

    renderPlayers(data.players || []);

    if (winnerEl) {
      if (roomStatus === 'finished' && data.winner) {
        const w = data.winner;
        winnerEl.hidden = false;
        winnerEl.textContent = '🏆 Переможець: ' + (w.avatar || '🐱') + ' ' + w.name + ' — ' + (w.peak_level || 0);
      } else {
        winnerEl.hidden = true;
      }
    }

    updateStartButton();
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

  if (startBtn) {
    startBtn.addEventListener('click', async () => {
      if (starting || roomStatus === 'active') return;
      starting = true;
      startBtn.disabled = true;
      try {
        const res = await fetch(startUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key: hostKey, duration: 10 })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.status === 'ok') {
          window.location.href = raceUrl;
          return;
        }
        if (data.state) applyState(data.state);
        alert('Не вдалося почати гру: ' + (data.message || 'спробуйте ще раз'));
      } catch (e) {
        alert('Помилка мережі. Спробуйте ще раз.');
      } finally {
        starting = false;
        updateStartButton();
        fetchState();
      }
    });
  }

  setInterval(fetchState, 500);
  fetchState();
})();
