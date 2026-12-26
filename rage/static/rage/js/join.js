(function () {
  const ds = document.body.dataset || {};
  const playerId = ds.playerId ? Number(ds.playerId) : null;
  const stateUrl = ds.stateUrl;
  const levelUrl = ds.levelUrl;

  // --- Вибір аватара (працює і до приєднання) ---
  const avatarInputs = document.querySelectorAll('.avatar-option input');
  avatarInputs.forEach(input => {
    input.addEventListener('change', () => {
      document.querySelectorAll('.avatar-option').forEach(label => {
        label.classList.remove('is-selected');
      });
      const label = input.closest('.avatar-option');
      if (label) label.classList.add('is-selected');
    });
  });

  // Далі — логіка лише для гравця, який уже приєднався
  if (!playerId) return;

  const statusEl = document.getElementById('join-status');
  const winnerEl = document.getElementById('join-winner');
  const waitingText = document.getElementById('join-waiting-text');
  const timerEl = document.getElementById('join-timer');
  const micBtn = document.getElementById('mic-btn');
  const visualizer = document.getElementById('mic-visualizer');
  const levelText = document.getElementById('level-text');
  const micStatus = document.getElementById('mic-status');

  const STATUS_TEXT = {
    waiting: 'Очікування',
    active: 'Гра триває',
    finished: 'Гра завершена'
  };

  let roomStatus = 'waiting';
  let deadline = 0;
  let busy = false;
  let micEnabled = false;
  let micError = false;
  let micTimer = null;
  let audioContext = null;
  let analyser = null;
  let microphone = null;

  function formatTime(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  function resetLevelUI() {
    if (visualizer) visualizer.style.width = '0%';
    if (levelText) levelText.textContent = 'Гучність: 0';
  }

  function updateTimer() {
    if (!timerEl) return;
    if (roomStatus === 'active') {
      const remain = Math.max(0, deadline - Date.now());
      timerEl.textContent = formatTime(Math.ceil(remain / 1000));
    } else {
      timerEl.textContent = '';
    }
  }

  function updateMicStatus() {
    if (!micStatus) return;
    if (micError) return;
    if (!micEnabled) {
      micStatus.textContent = 'Увімкніть мікрофон, щоб кричати під час гри';
      return;
    }
    if (roomStatus === 'active') {
      micStatus.textContent = 'Кричіть у мікрофон!';
    } else if (roomStatus === 'finished') {
      micStatus.textContent = 'Раунд завершено. Приготуйтеся до наступного!';
    } else {
      micStatus.textContent = 'Мікрофон готовий. Чекайте старту!';
    }
  }

  function getVolume() {
    if (!analyser) return 0;
    const data = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum += data[i];
    const avg = sum / data.length;
    const pct = Math.min(100, Math.round((avg / 255) * 200));

    if (visualizer) {
      visualizer.style.width = pct + '%';
      visualizer.style.background = pct > 70 ? '#ff4444' : '#FFC928';
    }
    if (levelText) levelText.textContent = 'Гучність: ' + pct;
    return pct;
  }

  function measureTick() {
    if (!micEnabled || roomStatus !== 'active') return;
    const level = getVolume();
    fetch(levelUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ player_id: playerId, level: level, peak: level })
    }).catch(() => {});
  }

  async function enableMic() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      micError = true;
      if (micStatus) {
        micStatus.textContent = 'Мікрофон потребує HTTPS або localhost. Відкрийте сайт через https.';
      }
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioContext = new (window.AudioContext || window.webkitAudioContext)();
      if (audioContext.state === 'suspended') {
        await audioContext.resume().catch(() => {});
      }
      microphone = audioContext.createMediaStreamSource(stream);
      analyser = audioContext.createAnalyser();
      analyser.fftSize = 256;
      microphone.connect(analyser);
      micError = false;
      return true;
    } catch (e) {
      micError = true;
      if (micStatus) {
        micStatus.textContent = 'Мікрофон недоступний: ' + (e && e.message ? e.message : 'помилка');
      }
      return false;
    }
  }

  if (micBtn) {
    micBtn.addEventListener('click', async () => {
      if (micEnabled) {
        micEnabled = false;
        if (micTimer) {
          clearInterval(micTimer);
          micTimer = null;
        }
        micBtn.textContent = 'Увімкнути мікрофон';
        micBtn.classList.remove('btn-mic-active');
        resetLevelUI();
        updateMicStatus();
        return;
      }

      const ok = await enableMic();
      if (!ok) return;

      micEnabled = true;
      micBtn.textContent = 'Вимкнути мікрофон';
      micBtn.classList.add('btn-mic-active');
      updateMicStatus();
      if (!micTimer) {
        micTimer = setInterval(measureTick, 200);
      }
    });
  }

  function applyState(data) {
    roomStatus = data.status || 'waiting';

    if (statusEl) {
      statusEl.textContent = STATUS_TEXT[roomStatus] || roomStatus;
      statusEl.className = 'status-pill status-' + roomStatus;
    }

    if (roomStatus === 'active') {
      deadline = Date.now() + (data.remaining_ms || 0);
      if (waitingText) waitingText.textContent = 'Кричіть! Час пішов!';
      if (audioContext && audioContext.state === 'suspended') {
        audioContext.resume().catch(() => {});
      }
    } else if (roomStatus === 'finished') {
      deadline = 0;
      if (waitingText) waitingText.textContent = 'Раунд завершено. Очікуйте наступну гру...';
      resetLevelUI();
    } else {
      deadline = 0;
      if (waitingText) waitingText.textContent = 'Очікуйте на старт гри. Ведучий скоро почне раунд!';
      resetLevelUI();
    }

    if (winnerEl) {
      if (roomStatus === 'finished' && data.winner) {
        const w = data.winner;
        winnerEl.hidden = false;
        winnerEl.textContent = '🏆 Переможець: ' + (w.avatar || '🐱') + ' ' + w.name + ' (' + (w.peak_level || 0) + ')';
      } else {
        winnerEl.hidden = true;
      }
    }

    updateMicStatus();
    updateTimer();
  }

  async function fetchState() {
    if (busy) return;
    busy = true;
    try {
      const res = await fetch(stateUrl, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        applyState(data);
      }
    } catch (e) {
      // мережа тимчасово недоступна — просто чекаємо наступний опитування
    } finally {
      busy = false;
    }
  }

  setInterval(fetchState, 400);
  setInterval(updateTimer, 200);
  updateMicStatus();
  fetchState();
})();
