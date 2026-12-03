(() => {
  'use strict';

  const STORAGE_KEY = 'daily_pulse_v1';

  const DEFAULT_EXERCISES = [
    { id: 'pushups', name: 'Push Ups', type: 'reps_sets', sets: 2, min: 8, max: 12 },
    { id: 'situps', name: 'Sit Ups', type: 'reps', sets: 1, min: 10, max: 15 },
    { id: 'squats', name: 'Bodyweight Squats', type: 'reps', sets: 1, min: 12, max: 15 },
    { id: 'plank', name: 'Plank', type: 'timer', sets: 1, min: 20, max: 30 },
    { id: 'shadowboxing', name: 'Shadowboxing', type: 'timer', sets: 1, min: 60, max: 60 },
    { id: 'frontkicks', name: 'Front Kicks', type: 'per_side', sets: 1, min: 8, max: 8 },
    { id: 'kneestrikes', name: 'Knee Strikes', type: 'per_side', sets: 1, min: 8, max: 8 },
    { id: 'climbers', name: 'Mountain Climbers', type: 'reps', sets: 1, min: 20, max: 20 }
  ];

  // --- Helpers ---
  function todayKey(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function formatDisplayDate(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  }

  function formatTarget(ex) {
    const range = ex.min === ex.max ? `${ex.max}` : `${ex.min}–${ex.max}`;
    if (ex.type === 'timer') return `${range} sec`;
    if (ex.type === 'per_side') return `${range} each leg`;
    if (ex.type === 'reps_sets') return `${ex.sets} sets × ${range} reps`;
    return `${range} reps`;
  }

  function formatSeconds(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  // --- Audio (Web Audio API, zero external assets) ---
  let audioCtx = null;
  function playTone(freq = 880, duration = 0.12) {
    if (!state.soundEnabled) return;
    try {
      if (!audioCtx) {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) return;
        audioCtx = new AudioContext();
      }
      if (audioCtx.state === 'suspended') {
        audioCtx.resume();
      }
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.15, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + duration);
    } catch {
      // Ignore audio errors on restricted devices
    }
  }

  // --- State ---
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.exercises) && parsed.logs) {
          return {
            exercises: parsed.exercises,
            logs: parsed.logs,
            soundEnabled: parsed.soundEnabled !== false
          };
        }
      }
    } catch {
      // Fallback to default
    }
    return {
      exercises: structuredClone(DEFAULT_EXERCISES),
      logs: {},
      soundEnabled: true
    };
  }

  let state = loadState();

  function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function getTodayDraft() {
    const key = todayKey();
    if (!state.logs[key]) {
      state.logs[key] = {
        date: key,
        savedAt: null,
        items: {}
      };
    }
    return state.logs[key];
  }

  function getItemLog(ex) {
    const draft = getTodayDraft();
    if (!draft.items[ex.id]) {
      draft.items[ex.id] = {
        completed: false,
        actualValue: ex.max,
        actualSets: ex.sets,
        effort: 'good'
      };
    }
    return draft.items[ex.id];
  }

  // --- Progression Logic ---
  function getProgressionSuggestion(ex) {
    const recentDates = Object.keys(state.logs)
      .filter((d) => state.logs[d].savedAt && d < todayKey())
      .sort()
      .reverse();

    let streak = 0;
    for (const d of recentDates) {
      const item = state.logs[d].items?.[ex.id];
      if (!item || !item.completed) break;
      const hitTop = item.actualValue >= ex.max && item.actualSets >= ex.sets;
      const comfortable = item.effort === 'easy' || item.effort === 'good';
      if (hitTop && comfortable) {
        streak += 1;
      } else {
        break;
      }
    }

    if (streak < 2) return null;

    if (ex.type === 'timer') {
      const nextMin = ex.min + 5;
      const nextMax = ex.max + 5;
      return {
        label: `Hit ${ex.max}s twice comfortably! Level up to ${nextMin === nextMax ? nextMax : `${nextMin}–${nextMax}`}s?`,
        apply: () => {
          ex.min = nextMin;
          ex.max = nextMax;
        }
      };
    }

    const step = ex.type === 'per_side' ? 1 : 2;
    const nextMin = ex.min + step;
    const nextMax = ex.max + step;
    return {
      label: `Crushed ${ex.max} twice! Bump target to ${nextMin === nextMax ? nextMax : `${nextMin}–${nextMax}`}?`,
      apply: () => {
        ex.min = nextMin;
        ex.max = nextMax;
      }
    };
  }

  // --- Streaks ---
  function calculateStreaks() {
    const savedDates = new Set(
      Object.keys(state.logs).filter((d) => {
        const log = state.logs[d];
        return log.savedAt && Object.values(log.items || {}).some((i) => i.completed);
      })
    );

    const sorted = Array.from(savedDates).sort();
    let best = 0;
    let run = 0;
    let prev = null;

    for (const d of sorted) {
      if (prev) {
        const prevDt = new Date(prev + 'T00:00:00');
        const curDt = new Date(d + 'T00:00:00');
        const diffDays = Math.round((curDt - prevDt) / 86400000);
        run = diffDays === 1 ? run + 1 : 1;
      } else {
        run = 1;
      }
      if (run > best) best = run;
      prev = d;
    }

    // Current streak: check today or yesterday backwards
    let current = 0;
    const cursor = new Date();
    if (!savedDates.has(todayKey(cursor))) {
      cursor.setDate(cursor.getDate() - 1);
    }
    while (savedDates.has(todayKey(cursor))) {
      current += 1;
      cursor.setDate(cursor.getDate() - 1);
    }

    return { current, best, total: savedDates.size };
  }

  // --- Timers (only one active at a time) ---
  const timers = {}; // { [exId]: { remaining, intervalId } }

  function stopTimer(exId) {
    const t = timers[exId];
    if (t && t.intervalId) {
      clearInterval(t.intervalId);
      t.intervalId = null;
    }
  }

  function startTimer(ex) {
    // Pause other running timers
    Object.keys(timers).forEach((id) => {
      if (id !== ex.id) stopTimer(id);
    });

    if (!timers[ex.id]) {
      timers[ex.id] = { remaining: ex.max, intervalId: null };
    }
    const t = timers[ex.id];
    if (t.remaining <= 0) t.remaining = ex.max;

    playTone(660, 0.08);
    t.intervalId = setInterval(() => {
      t.remaining -= 1;
      if (t.remaining > 0 && t.remaining <= 3) {
        playTone(520, 0.07);
      }
      if (t.remaining <= 0) {
        t.remaining = 0;
        stopTimer(ex.id);
        playTone(988, 0.25);
        setTimeout(() => playTone(1174, 0.3), 180);

        const item = getItemLog(ex);
        item.completed = true;
        item.actualValue = ex.max;
        saveState();
      }
      renderToday();
    }, 1000);

    renderToday();
  }

  function resetTimer(ex) {
    stopTimer(ex.id);
    timers[ex.id] = { remaining: ex.max, intervalId: null };
    renderToday();
  }

  // --- DOM Refs ---
  const todayDateEl = document.getElementById('today-date');
  const soundToggleBtn = document.getElementById('sound-toggle');
  const soundIconEl = document.getElementById('sound-icon');
  const headerStreakEl = document.getElementById('header-streak');
  const progressLabelEl = document.getElementById('progress-label');
  const progressPercentEl = document.getElementById('progress-percent');
  const progressFillEl = document.getElementById('progress-fill');
  const workoutListEl = document.getElementById('workout-list');
  const finishSessionBtn = document.getElementById('finish-session-btn');
  const sessionStatusMsg = document.getElementById('session-status-msg');

  // --- Render Today ---
  function renderToday() {
    const key = todayKey();
    todayDateEl.textContent = formatDisplayDate(key);
    soundIconEl.textContent = state.soundEnabled ? '🔊' : '🔇';

    const streaks = calculateStreaks();
    headerStreakEl.textContent = String(streaks.current);

    const draft = getTodayDraft();
    let completedCount = 0;

    workoutListEl.innerHTML = '';

    state.exercises.forEach((ex) => {
      const item = getItemLog(ex);
      if (item.completed) completedCount += 1;

      const card = document.createElement('article');
      card.className = `exercise-card${item.completed ? ' completed' : ''}`;

      // Top row
      const top = document.createElement('div');
      top.className = 'exercise-top';

      const info = document.createElement('div');
      const title = document.createElement('div');
      title.className = 'exercise-title';
      title.textContent = ex.name;

      const target = document.createElement('div');
      target.className = 'exercise-target';
      target.textContent = `Target: ${formatTarget(ex)}`;

      info.append(title, target);

      const checkBtn = document.createElement('button');
      checkBtn.type = 'button';
      checkBtn.className = 'check-btn';
      checkBtn.setAttribute('aria-label', `Mark ${ex.name} ${item.completed ? 'incomplete' : 'complete'}`);
      checkBtn.textContent = item.completed ? '✓' : '○';
      checkBtn.addEventListener('click', () => {
        item.completed = !item.completed;
        saveState();
        renderToday();
      });

      top.append(info, checkBtn);
      card.appendChild(top);

      // Progression nudge
      const suggestion = getProgressionSuggestion(ex);
      if (suggestion) {
        const nudge = document.createElement('div');
        nudge.className = 'nudge-banner';
        const msg = document.createElement('span');
        msg.textContent = suggestion.label;
        const applyBtn = document.createElement('button');
        applyBtn.type = 'button';
        applyBtn.className = 'nudge-btn';
        applyBtn.textContent = 'Level Up';
        applyBtn.addEventListener('click', () => {
          suggestion.apply();
          item.actualValue = ex.max;
          saveState();
          renderToday();
          renderRoutineEditor();
        });
        nudge.append(msg, applyBtn);
        card.appendChild(nudge);
      }

      // Controls
      const controls = document.createElement('div');
      controls.className = 'exercise-controls';

      if (ex.type === 'timer') {
        const t = timers[ex.id] || { remaining: ex.max, intervalId: null };
        const isRunning = Boolean(t.intervalId);

        const timerRow = document.createElement('div');
        timerRow.className = 'timer-row';

        const display = document.createElement('div');
        display.className = `timer-display${isRunning ? ' running' : ''}`;
        display.textContent = formatSeconds(t.remaining);

        const btns = document.createElement('div');
        btns.className = 'timer-btns';

        const toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = 'timer-btn primary';
        toggleBtn.textContent = isRunning ? 'Pause' : (t.remaining < ex.max && t.remaining > 0 ? 'Resume' : 'Start');
        toggleBtn.addEventListener('click', () => {
          if (isRunning) {
            stopTimer(ex.id);
            renderToday();
          } else {
            startTimer(ex);
          }
        });

        const resetBtn = document.createElement('button');
        resetBtn.type = 'button';
        resetBtn.className = 'timer-btn';
        resetBtn.textContent = 'Reset';
        resetBtn.addEventListener('click', () => resetTimer(ex));

        btns.append(toggleBtn, resetBtn);
        timerRow.append(display, btns);
        controls.appendChild(timerRow);
      } else {
        // Rep / Per-side / Sets stepper
        if (ex.type === 'reps_sets') {
          controls.appendChild(
            createStepperRow('Sets done', item.actualSets, 1, 10, (val) => {
              item.actualSets = val;
              saveState();
              renderToday();
            })
          );
        }
        const unitLabel = ex.type === 'per_side' ? 'Reps each leg' : 'Reps done';
        controls.appendChild(
          createStepperRow(unitLabel, item.actualValue, 1, 200, (val) => {
            item.actualValue = val;
            saveState();
            renderToday();
          })
        );
      }

      // Effort row
      const effortRow = document.createElement('div');
      effortRow.className = 'effort-row';

      const effortLabel = document.createElement('span');
      effortLabel.className = 'stepper-label';
      effortLabel.textContent = 'Effort';

      const pills = document.createElement('div');
      pills.className = 'effort-pills';
      ['easy', 'good', 'hard'].forEach((level) => {
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = `effort-pill${item.effort === level ? ' active' : ''}`;
        pill.dataset.effort = level;
        pill.textContent = level[0].toUpperCase() + level.slice(1);
        pill.addEventListener('click', () => {
          item.effort = level;
          saveState();
          renderToday();
        });
        pills.appendChild(pill);
      });

      effortRow.append(effortLabel, pills);
      controls.appendChild(effortRow);

      card.appendChild(controls);
      workoutListEl.appendChild(card);
    });

    const total = state.exercises.length || 1;
    const pct = Math.round((completedCount / total) * 100);
    progressLabelEl.textContent = `${completedCount} of ${state.exercises.length} completed`;
    progressPercentEl.textContent = `${pct}%`;
    progressFillEl.style.width = `${pct}%`;

    if (draft.savedAt) {
      const savedTime = new Date(draft.savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      sessionStatusMsg.textContent = `Saved today at ${savedTime}`;
      finishSessionBtn.textContent = "Update Today's Workout";
    } else {
      sessionStatusMsg.textContent = '';
      finishSessionBtn.textContent = "Save Today's Workout";
    }
  }

  function createStepperRow(label, value, min, max, onChange) {
    const row = document.createElement('div');
    row.className = 'stepper-row';

    const lbl = document.createElement('span');
    lbl.className = 'stepper-label';
    lbl.textContent = label;

    const stepper = document.createElement('div');
    stepper.className = 'stepper';

    const dec = document.createElement('button');
    dec.type = 'button';
    dec.textContent = '−';
    dec.addEventListener('click', () => onChange(Math.max(min, value - 1)));

    const valSpan = document.createElement('span');
    valSpan.textContent = String(value);

    const inc = document.createElement('button');
    inc.type = 'button';
    inc.textContent = '+';
    inc.addEventListener('click', () => onChange(Math.min(max, value + 1)));

    stepper.append(dec, valSpan, inc);
    row.append(lbl, stepper);
    return row;
  }

  // --- Render History ---
  function renderHistory() {
    const streaks = calculateStreaks();
    document.getElementById('stat-current-streak').textContent = String(streaks.current);
    document.getElementById('stat-best-streak').textContent = String(streaks.best);
    document.getElementById('stat-total-sessions').textContent = String(streaks.total);

    const heatmapEl = document.getElementById('heatmap-strip');
    heatmapEl.innerHTML = '';
    const totalExercises = state.exercises.length || 1;

    for (let i = 13; i >= 0; i--) {
      const dt = new Date();
      dt.setDate(dt.getDate() - i);
      const key = todayKey(dt);
      const log = state.logs[key];
      const cell = document.createElement('div');
      cell.className = 'heat-cell';
      cell.title = key;
      cell.textContent = String(dt.getDate());

      if (log && log.savedAt) {
        const doneCount = Object.values(log.items || {}).filter((x) => x.completed).length;
        if (doneCount >= totalExercises) {
          cell.classList.add('done-full');
        } else if (doneCount > 0) {
          cell.classList.add('done-partial');
        }
      }
      heatmapEl.appendChild(cell);
    }

    const historyListEl = document.getElementById('history-list');
    historyListEl.innerHTML = '';

    const savedKeys = Object.keys(state.logs)
      .filter((k) => state.logs[k].savedAt)
      .sort()
      .reverse();

    if (savedKeys.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'hint-text';
      empty.textContent = 'No saved workouts yet. Complete today’s routine to start your streak!';
      historyListEl.appendChild(empty);
      return;
    }

    savedKeys.slice(0, 20).forEach((k) => {
      const log = state.logs[k];
      const items = Object.values(log.items || {});
      const done = items.filter((i) => i.completed).length;

      const el = document.createElement('div');
      el.className = 'history-item';

      const head = document.createElement('div');
      head.className = 'history-item-head';
      head.innerHTML = `<span>${formatDisplayDate(k)}</span><span>${done}/${state.exercises.length} done</span>`;

      const sub = document.createElement('div');
      sub.className = 'history-item-sub';
      const summaryParts = state.exercises
        .filter((ex) => log.items?.[ex.id]?.completed)
        .map((ex) => {
          const it = log.items[ex.id];
          if (ex.type === 'timer') return `${ex.name} (${it.actualValue}s)`;
          if (ex.type === 'reps_sets') return `${ex.name} (${it.actualSets}×${it.actualValue})`;
          return `${ex.name} (${it.actualValue})`;
        });
      sub.textContent = summaryParts.length ? summaryParts.join(' • ') : 'Partial session';

      el.append(head, sub);
      historyListEl.appendChild(el);
    });
  }

  // --- Render Routine Editor ---
  const modal = document.getElementById('exercise-modal');
  const exerciseForm = document.getElementById('exercise-form');
  const editIdInput = document.getElementById('edit-exercise-id');
  const nameInput = document.getElementById('input-name');
  const typeInput = document.getElementById('input-type');
  const setsInput = document.getElementById('input-sets');
  const minInput = document.getElementById('input-min');
  const maxInput = document.getElementById('input-max');
  const deleteExBtn = document.getElementById('delete-exercise-btn');

  function openExerciseModal(ex = null) {
    document.getElementById('modal-title').textContent = ex ? 'Edit Exercise' : 'Add Exercise';
    editIdInput.value = ex ? ex.id : '';
    nameInput.value = ex ? ex.name : '';
    typeInput.value = ex ? ex.type : 'reps';
    setsInput.value = ex ? ex.sets : 1;
    minInput.value = ex ? ex.min : 10;
    maxInput.value = ex ? ex.max : 15;
    deleteExBtn.hidden = !ex;
    modal.showModal();
  }

  function renderRoutineEditor() {
    const listEl = document.getElementById('routine-editor-list');
    listEl.innerHTML = '';
    state.exercises.forEach((ex) => {
      const row = document.createElement('div');
      row.className = 'routine-row';

      const info = document.createElement('div');
      const name = document.createElement('div');
      name.className = 'routine-row-name';
      name.textContent = ex.name;
      const target = document.createElement('div');
      target.className = 'routine-row-target';
      target.textContent = formatTarget(ex);
      info.append(name, target);

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'secondary-btn small-btn';
      editBtn.textContent = 'Edit';
      editBtn.addEventListener('click', () => openExerciseModal(ex));

      row.append(info, editBtn);
      listEl.appendChild(row);
    });
  }

  // --- Events ---
  soundToggleBtn.addEventListener('click', () => {
    state.soundEnabled = !state.soundEnabled;
    saveState();
    renderToday();
  });

  finishSessionBtn.addEventListener('click', () => {
    const draft = getTodayDraft();
    draft.savedAt = new Date().toISOString();
    saveState();
    playTone(880, 0.15);
    renderToday();
    renderHistory();
  });

  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.tab-panel').forEach((panel) => {
        const active = panel.id === `tab-${target}`;
        panel.hidden = !active;
        panel.classList.toggle('active', active);
      });
      if (target === 'history') renderHistory();
      if (target === 'routine') renderRoutineEditor();
    });
  });

  document.getElementById('add-exercise-btn').addEventListener('click', () => openExerciseModal(null));
  document.getElementById('close-modal-btn').addEventListener('click', () => modal.close());

  exerciseForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const id = editIdInput.value || `ex_${Date.now()}`;
    const minVal = Math.max(1, Number(minInput.value));
    const maxVal = Math.max(minVal, Number(maxInput.value));
    const updated = {
      id,
      name: nameInput.value.trim(),
      type: typeInput.value,
      sets: Math.max(1, Number(setsInput.value)),
      min: minVal,
      max: maxVal
    };

    const idx = state.exercises.findIndex((x) => x.id === id);
    if (idx >= 0) {
      state.exercises[idx] = updated;
    } else {
      state.exercises.push(updated);
    }

    saveState();
    modal.close();
    renderToday();
    renderRoutineEditor();
  });

  deleteExBtn.addEventListener('click', () => {
    const id = editIdInput.value;
    state.exercises = state.exercises.filter((x) => x.id !== id);
    saveState();
    modal.close();
    renderToday();
    renderRoutineEditor();
  });

  document.getElementById('export-btn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `daily-pulse-backup-${todayKey()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  document.getElementById('import-input').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (Array.isArray(parsed.exercises) && parsed.logs) {
          state = {
            exercises: parsed.exercises,
            logs: parsed.logs,
            soundEnabled: parsed.soundEnabled !== false
          };
          saveState();
          renderToday();
          renderHistory();
          renderRoutineEditor();
          alert('Backup imported successfully!');
        } else {
          alert('Invalid backup file format.');
        }
      } catch {
        alert('Could not read JSON file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  });

  document.getElementById('reset-routine-btn').addEventListener('click', () => {
    if (!confirm('Restore the default 8 exercises? Your workout history will be kept.')) return;
    state.exercises = structuredClone(DEFAULT_EXERCISES);
    saveState();
    renderToday();
    renderRoutineEditor();
  });

  // Register Service Worker for offline PWA support
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  // Initial render
  renderToday();
})();
