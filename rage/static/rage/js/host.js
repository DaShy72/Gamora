(function () {
  const ds = document.body.dataset || {};
  const stateUrl = ds.stateUrl;
  const startUrl = ds.startUrl;
  const hostKey = ds.hostKey || '';

  const playersList = document.getElementById('players-list');
  const countEl = document.getElementById('host-count');
  const statusEl = document.getElementById('host-status');
  const startBtn = document.getElementById('start-round');
  const winnerEl = document.getElementById('host-winner');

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

    const now = Date.now();
    const rows = players.map(p => {
      const lastSeen = p.last_seen ? new Date(p.last_seen).getTime() : 0;
      const alive = !!(p.is_mic_alive && lastSeen && (now - lastSeen) < 5000);
      return { p: p, alive: alive };
    });

    const sig = JSON.stringify(rows.map(r => [r.p.id, r.p.name, r.p.avatar, r.p.peak_level, r.alive]));
    if (sig === lastPlayersSig) return;
    lastPlayersSig = sig;

    if (!playersList) return;
    if (!rows.length) {
      playersList.innerHTML = '<p class="empty">Ще ніхто не приєднався</p>';
      return;
    }
    playersList.innerHTML = rows.map(r => (
      '<div class="player-row">' +
        '<span class="player-avatar">' + escapeHtml(r.p.avatar || '🐱') + '</span>' +
        '<span class="player-name">' + escapeHtml(r.p.name) + '</span>' +
        '<span class="level">' + (r.p.peak_level || 0) + '</span>' +
        '<span class="mic-status' + (r.alive ? ' mic-alive' : '') + '">' +
          'Мікрофон: ' + (r.alive ? 'активний' : 'неактивний') +
        '</span>' +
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
          if (data.state) applyState(data.state);
        } else {
          if (data.state) applyState(data.state);
          else alert('Не вдалося почати гру: ' + (data.message || 'спробуйте ще раз'));
        }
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
