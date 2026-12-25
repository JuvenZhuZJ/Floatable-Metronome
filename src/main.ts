import './styles.css';
import {
  clampBpm,
  createDefaultAccents,
  DEFAULT_STATE,
  getTempoMarking,
  LANGUAGE_OPTIONS,
  SOUND_OPTIONS,
  type AccentLevel,
  type LanguageCode,
  type MetronomeState,
  type PresetItem,
  type RhythmPattern,
  type SoundId,
  type ThemeMode,
  type WindowMode,
} from './types';
import { getTranslations } from './i18n/translations';
import { MetronomeEngine, type BeatVisualEvent } from './audio/metronomeEngine';
import {
  checkForNativeUpdate,
  closeNativeWindow,
  getNativeAppVersion,
  installNativeUpdate,
  isTauriRuntime,
  minimizeToTray,
  registerNativeListeners,
  setNativeAlwaysOnTop,
  setNativeClickThrough,
  setNativeGhostButtonRect,
  setNativeOpacity,
  setNativeWindowMode,
  startNativeDrag,
  triggerNativeMonitorFlash,
  type UpdateCheckResult,
} from './bridge/tauriBridge';

const STORAGE_KEY = 'floatable_metronome_state_v1';

function loadState(): MetronomeState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_STATE);
    const parsed = JSON.parse(raw) as Partial<MetronomeState>;
    const merged: MetronomeState = {
      ...structuredClone(DEFAULT_STATE),
      ...parsed,
      speedTrainer: {
        ...DEFAULT_STATE.speedTrainer,
        ...(parsed.speedTrainer ?? {}),
      },
      mutedBars: {
        ...DEFAULT_STATE.mutedBars,
        ...(parsed.mutedBars ?? {}),
      },
      accentChannels: parsed.accentChannels?.length === 3
        ? parsed.accentChannels
        : structuredClone(DEFAULT_STATE.accentChannels),
      presets: Array.isArray(parsed.presets) && parsed.presets.length > 0
        ? parsed.presets
        : structuredClone(DEFAULT_STATE.presets),
    };
    if (merged.accents.length !== merged.beats) {
      merged.accents = createDefaultAccents(merged.beats);
    }
    if (merged.opacity >= 100) {
      merged.opacity = 65;
    }
    return merged;
  } catch {
    return structuredClone(DEFAULT_STATE);
  }
}

let state: MetronomeState = loadState();
let isPlaying = false;
let isEditingBpm = false;
let activePopover: 'subdivision' | 'timesig' | null = null;
let wheelAngleDeg = 32;
let activeBeatIndex = -1;
let isCountInActive = false;
let currentBarNumber = 1;
let beatFlashTimeout: number | null = null;
let screenFlashTimeout: number | null = null;
let numberFlashTimeout: number | null = null;
let pendulumRafId: number | null = null;

const GH_TOKEN_STORAGE_KEY = 'floatable_metronome_gh_token';
let appVersion = '0.1.0';
let updateCheckResult: UpdateCheckResult | null = null;
let updateBusy = false;
let updateMessage = '';
let githubToken = localStorage.getItem(GH_TOKEN_STORAGE_KEY) || '';

async function handleCheckUpdate(silent = false): Promise<void> {
  if (updateBusy) return;
  updateBusy = true;
  if (!silent) {
    updateMessage = 'Checking for updates...';
    renderApp();
  }
  try {
    const res = await checkForNativeUpdate(githubToken);
    updateCheckResult = res;
    appVersion = res.current_version;
    if (res.has_update) {
      updateMessage = `Update available: v${res.latest_version}`;
    } else if (!silent) {
      updateMessage = `Up to date (v${res.current_version})`;
    }
  } catch (err) {
    if (!silent) {
      updateMessage = err instanceof Error ? err.message : String(err);
    }
  } finally {
    updateBusy = false;
    renderApp();
  }
}

async function handleInstallUpdate(): Promise<void> {
  if (updateBusy || !updateCheckResult?.download_url || !updateCheckResult?.asset_name) return;
  updateBusy = true;
  updateMessage = `Downloading v${updateCheckResult.latest_version}...`;
  renderApp();
  try {
    await installNativeUpdate(
      updateCheckResult.download_url,
      updateCheckResult.asset_name,
      githubToken
    );
  } catch (err) {
    updateBusy = false;
    updateMessage = err instanceof Error ? err.message : String(err);
    renderApp();
  }
}

function saveState(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota errors (e.g. very large custom WAV)
  }
}

const engine = new MetronomeEngine(() => state, {
  onBeatVisual: handleBeatVisual,
  onBpmAutoChange: (newBpm) => {
    state.bpm = newBpm;
    saveState();
    updateBpmDom();
  },
  onStateChange: (playing) => {
    isPlaying = playing;
    if (!playing) {
      activeBeatIndex = -1;
      isCountInActive = false;
      stopPendulumLoop();
      clearFlashes();
    } else if (state.pendulumMode) {
      startPendulumLoop();
    }
    updatePlayStateDom();
  },
});

function applyTheme(): void {
  const root = document.documentElement;
  if (state.theme === 'system') {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    root.dataset.theme = prefersDark ? 'dark' : 'light';
  } else {
    root.dataset.theme = state.theme;
  }
}

function getSubdivisionIconSvg(sub: number): string {
  switch (sub) {
    case 1:
      return `<svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3v10.55A4 4 0 1 0 14 17V5h2V3h-4z"/></svg>`;
    case 2:
      return `<svg width="28" height="26" viewBox="0 0 28 24" fill="currentColor"><path d="M9 4v11.2A3.2 3.2 0 1 0 11 18V7h9v8.2A3.2 3.2 0 1 0 22 18V4H9z"/></svg>`;
    case 3:
      return `<svg width="30" height="26" viewBox="0 0 32 24" fill="currentColor"><text x="16" y="8" text-anchor="middle" font-size="8" font-weight="800">3</text><path d="M6 10v7.5a2.3 2.3 0 1 0 1.6 2.1V12h7.4v5.5a2.3 2.3 0 1 0 1.6 2.1V12H24v5.5a2.3 2.3 0 1 0 1.6 2.1V10H6z"/></svg>`;
    default:
      return `<svg width="30" height="26" viewBox="0 0 32 24" fill="currentColor"><text x="16" y="8" text-anchor="middle" font-size="8" font-weight="800">${sub}</text><path d="M7 10v7.5a2.2 2.2 0 1 0 1.6 2V12h6.4v5.5a2.2 2.2 0 1 0 1.6 2V12h6.4v5.5a2.2 2.2 0 1 0 1.6 2V10H7z"/><rect x="7" y="13" width="17.6" height="1.5"/></svg>`;
  }
}

function updateStripVisual(offsetPx: number): void {
  const ticks = document.getElementById('jog-strip-ticks');
  if (ticks) {
    ticks.style.backgroundPositionX = `${offsetPx}px`;
  }
}

const PIXEL_FONT_5X5: Record<string, string[]> = {
  A: ['.XX.', 'X..X', 'XXXX', 'X..X', 'X..X'],
  B: ['XXX.', 'X..X', 'XXX.', 'X..X', 'XXX.'],
  E: ['XXXX', 'X...', 'XXX.', 'X...', 'XXXX'],
  F: ['XXXX', 'X...', 'XXX.', 'X...', 'X...'],
  L: ['X...', 'X...', 'X...', 'X...', 'XXXX'],
  M: ['X...X', 'XX.XX', 'X.X.X', 'X...X', 'X...X'],
  N: ['X..X', 'XX.X', 'X.XX', 'X..X', 'X..X'],
  O: ['.XX.', 'X..X', 'X..X', 'X..X', '.XX.'],
  R: ['XXX.', 'X..X', 'XXX.', 'X.X.', 'X..X'],
  T: ['XXXXX', '..X..', '..X..', '..X..', '..X..'],
  ' ': ['..', '..', '..', '..', '..'],
};

function getPixelWordmarkSvg(): string {
  const words: { text: string; fill: string }[] = [
    { text: 'FLOATABLE', fill: 'var(--accent)' },
    { text: ' ', fill: 'none' },
    { text: 'METRONOME', fill: 'var(--text-secondary)' },
  ];

  const pitch = 2.2;
  const dot = 1.65;
  const rects: string[] = [];
  let cursorX = 0;

  for (const part of words) {
    for (const ch of part.text) {
      const glyph = PIXEL_FONT_5X5[ch];
      if (!glyph) continue;
      const w = glyph[0].length;
      for (let row = 0; row < glyph.length; row++) {
        for (let col = 0; col < w; col++) {
          if (glyph[row][col] === 'X') {
            const x = ((cursorX + col) * pitch).toFixed(2);
            const y = (row * pitch).toFixed(2);
            rects.push(
              `<rect x="${x}" y="${y}" width="${dot}" height="${dot}" rx="0.35" fill="${part.fill}"/>`
            );
          }
        }
      }
      cursorX += w + 1;
    }
  }

  const totalW = Math.max(1, (cursorX - 1) * pitch);
  const totalH = 5 * pitch;
  return `<svg class="brand-pixel-svg" viewBox="0 0 ${totalW.toFixed(1)} ${totalH.toFixed(1)}" role="img" aria-label="Floatable Metronome">${rects.join('')}</svg>`;
}

function handleBeatVisual(ev: BeatVisualEvent): void {
  if (ev.subIndex !== 0) return;

  activeBeatIndex = ev.beatIndex;
  isCountInActive = ev.isCountIn;
  currentBarNumber = ev.barNumber;

  const badgeEl = document.getElementById('oled-status-badge');
  if (badgeEl) {
    const t = getTranslations(state.language);
    if (ev.isCountIn) {
      badgeEl.textContent = `${t.countInBadge} ${ev.beatIndex + 1}`;
      badgeEl.style.background = 'var(--accent)';
      badgeEl.style.display = 'inline-block';
    } else if (ev.mutedBarProgress) {
      badgeEl.textContent = ev.mutedBarProgress;
      badgeEl.style.background = ev.isMutedBar ? '#f59e0b' : 'var(--accent)';
      badgeEl.style.display = 'inline-block';
    } else if (state.speedTrainer.enabled) {
      badgeEl.textContent = `${t.barLabel} ${ev.barNumber} → ${state.speedTrainer.targetBpm}`;
      badgeEl.style.background = 'var(--accent)';
      badgeEl.style.display = 'inline-block';
    } else {
      badgeEl.style.display = 'none';
    }
  }

  // Flash accent marker pads (when not in pendulum mode, or mini-strip)
  if (state.flashAccentMarkers && !state.pendulumMode) {
    const pads = document.querySelectorAll<HTMLElement>('.accent-pad');
    pads.forEach((pad, idx) => pad.classList.toggle('flashing', idx === ev.beatIndex && ev.accent > 0));
    const miniCells = document.querySelectorAll<HTMLElement>('.mini-led-cell');
    miniCells.forEach((cell, idx) =>
      cell.classList.toggle('flashing', idx === ev.beatIndex && ev.accent > 0)
    );

    if (beatFlashTimeout) window.clearTimeout(beatFlashTimeout);
    const flashDur = Math.min(130, Math.max(45, ev.beatDuration * 450));
    beatFlashTimeout = window.setTimeout(() => {
      pads.forEach((pad) => pad.classList.remove('flashing'));
      miniCells.forEach((cell) => cell.classList.remove('flashing'));
    }, flashDur);
  }

  // Flash screen (window edge + native full-monitor click-through overlay on Windows)
  if (state.flashScreen && ev.accent > 0) {
    const flashEl = document.getElementById('screen-flash');
    if (flashEl) {
      flashEl.classList.add('active');
      if (screenFlashTimeout) window.clearTimeout(screenFlashTimeout);
      screenFlashTimeout = window.setTimeout(() => flashEl.classList.remove('active'), 85);
    }
    const intensity = ev.accent === 3 ? 1.0 : ev.accent === 2 ? 0.65 : 0.4;
    void triggerNativeMonitorFlash(intensity, 'rgba(0, 196, 180, 0.92)');
  }

  // Flash large beat numbers behind jog wheel
  if (state.flashNumbers && ev.accent > 0) {
    const numEl = document.getElementById('flash-number-bg');
    if (numEl) {
      numEl.textContent = String(ev.beatIndex + 1);
      numEl.classList.add('active');
      if (numberFlashTimeout) window.clearTimeout(numberFlashTimeout);
      numberFlashTimeout = window.setTimeout(() => numEl.classList.remove('active'), 110);
    }
  }
}

function clearFlashes(): void {
  document.querySelectorAll('.accent-pad.flashing').forEach((el) => el.classList.remove('flashing'));
  document.querySelectorAll('.mini-led-cell.flashing').forEach((el) => el.classList.remove('flashing'));
  document.getElementById('screen-flash')?.classList.remove('active');
  document.getElementById('flash-number-bg')?.classList.remove('active');
  const badgeEl = document.getElementById('oled-status-badge');
  if (badgeEl && !state.speedTrainer.enabled) {
    badgeEl.style.display = 'none';
  }
}

function startPendulumLoop(): void {
  stopPendulumLoop();
  const tick = () => {
    if (!isPlaying || !state.pendulumMode) return;
    const pos = engine.getPendulumPosition();
    const pct = `${(6 + pos * 88).toFixed(2)}%`;
    const beam = document.getElementById('pendulum-beam');
    const miniBeam = document.getElementById('mini-pendulum-beam');
    if (beam) {
      beam.classList.add('visible');
      beam.style.left = pct;
    }
    if (miniBeam) {
      miniBeam.classList.add('visible');
      miniBeam.style.left = pct;
    }
    pendulumRafId = window.requestAnimationFrame(tick);
  };
  pendulumRafId = window.requestAnimationFrame(tick);
}

function stopPendulumLoop(): void {
  if (pendulumRafId !== null) {
    window.cancelAnimationFrame(pendulumRafId);
    pendulumRafId = null;
  }
}

function setBpm(nextBpm: number): void {
  const clamped = clampBpm(nextBpm);
  if (clamped === state.bpm) return;
  state.bpm = clamped;
  saveState();
  updateBpmDom();
}

function updateBpmDom(): void {
  const bpmText = document.getElementById('bpm-display-btn');
  if (bpmText) bpmText.textContent = String(state.bpm);
  const miniBpm = document.getElementById('mini-bpm-num');
  if (miniBpm) miniBpm.textContent = String(state.bpm);
  const markingEl = document.getElementById('tempo-marking');
  if (markingEl) markingEl.textContent = getTempoMarking(state.bpm);
}

function updatePlayStateDom(): void {
  const playBtn = document.getElementById('play-btn');
  const miniPlayBtn = document.getElementById('mini-play-btn');
  const beam = document.getElementById('pendulum-beam');
  const miniBeam = document.getElementById('mini-pendulum-beam');

  playBtn?.classList.toggle('playing', isPlaying);
  playBtn?.setAttribute('aria-pressed', String(isPlaying));
  playBtn?.setAttribute('aria-label', isPlaying ? 'Pause metronome' : 'Play metronome');
  miniPlayBtn?.classList.toggle('playing', isPlaying);

  const showPendulum = isPlaying && state.pendulumMode;
  beam?.classList.toggle('visible', showPendulum);
  miniBeam?.classList.toggle('visible', showPendulum);
}

function cycleAccent(index: number): void {
  const current = state.accents[index] ?? 1;
  // Exact Soundbrenner cycle: Level 1 -> Level 2 -> Level 3 -> Muted (0) -> Level 1
  const next: AccentLevel = current === 1 ? 2 : current === 2 ? 3 : current === 3 ? 0 : 1;
  state.accents[index] = next;
  saveState();
  renderApp();
}

function setBeats(beats: number): void {
  const clamped = Math.min(18, Math.max(1, beats));
  const nextAccents: AccentLevel[] = Array.from({ length: clamped }, (_, i) => {
    if (i < state.accents.length) return state.accents[i];
    return i === 0 ? 3 : 1;
  });
  state.beats = clamped;
  state.accents = nextAccents;
  saveState();
  renderApp();
}

function setWindowMode(mode: WindowMode): void {
  state.windowMode = mode;
  saveState();
  void setNativeWindowMode(mode);
  renderApp();
}

function syncGhostButtonRect(): void {
  if (!state.clickThrough) return;
  window.requestAnimationFrame(() => {
    const id = state.windowMode === 'mini' ? 'mini-btn-ghost' : 'btn-ghost';
    const btn = document.getElementById(id);
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (rect.width > 0 && rect.height > 0 && vw > 0 && vh > 0) {
      void setNativeGhostButtonRect(
        rect.left / vw,
        rect.top / vh,
        rect.width / vw,
        rect.height / vh
      );
    }
  });
}

function toggleAlwaysOnTop(): void {
  state.alwaysOnTop = !state.alwaysOnTop;
  if (!state.alwaysOnTop && state.clickThrough) {
    state.clickThrough = false;
    void setNativeClickThrough(false);
  }
  saveState();
  void setNativeAlwaysOnTop(state.alwaysOnTop);
  renderApp();
}

function toggleGhostMode(): void {
  state.clickThrough = !state.clickThrough;
  if (state.clickThrough && !state.alwaysOnTop) {
    state.alwaysOnTop = true;
    void setNativeAlwaysOnTop(true);
  }
  saveState();
  renderApp();
  syncGhostButtonRect();
  void setNativeClickThrough(state.clickThrough);
}

function applyGhostOpacityDom(): void {
  const shell = document.getElementById('app-shell');
  if (shell) {
    shell.style.opacity = state.clickThrough ? String(state.opacity / 100) : '1';
  }
}

function setOpacity(val: number): void {
  state.opacity = Math.min(95, Math.max(25, Math.round(val)));
  saveState();
  applyGhostOpacityDom();
  const label = document.getElementById('opacity-value-label');
  if (label) label.textContent = `${state.opacity}%`;
}

function triggerTap(): void {
  const bpm = engine.tap();
  if (bpm !== null) {
    setBpm(bpm);
  }
  const tapBtn = document.getElementById('tap-btn');
  if (tapBtn) {
    tapBtn.classList.add('tapped');
    window.setTimeout(() => tapBtn.classList.remove('tapped'), 110);
  }
}

function renderAccentPadsHtml(): string {
  return state.accents
    .map((level, idx) => {
      const fillPct = level === 3 ? '100%' : level === 2 ? '66.6%' : level === 1 ? '33.3%' : '0%';
      const isMuted = level === 0;
      const isFlashing = activeBeatIndex === idx && isPlaying && state.flashAccentMarkers && !state.pendulumMode;
      return `
        <button
          class="accent-pad ${isMuted ? 'muted-pad' : ''} ${isFlashing ? 'flashing' : ''}"
          data-accent-idx="${idx}"
          aria-label="Accent marker ${idx + 1}"
          title="Beat ${idx + 1} (click to cycle accent)"
        >
          <span class="accent-pad-fill" style="--fill-pct: ${fillPct};"></span>
        </button>
      `;
    })
    .join('');
}

function renderMiniLedStripHtml(): string {
  return state.accents
    .map((level, idx) => `<div class="mini-led-cell accent-${level}" data-mini-idx="${idx}"></div>`)
    .join('');
}

function renderSidebarContent(): string {
  const t = getTranslations(state.language);

  if (state.sidebarTab === 'presets') {
    const presetRows = state.presets
      .map(
        (p) => `
      <div class="preset-item">
        <div>
          <div class="setting-label">${escapeHtml(p.name)}</div>
          <div class="preset-meta">${p.bpm} BPM · ${p.beats}/${p.denominator} · ÷${p.subdivision}${
            p.swing > 50 ? ` · Swing ${p.swing}%` : ''
          }</div>
        </div>
        <div style="display:flex; gap:4px;">
          <button class="mini-action-btn" data-load-preset="${p.id}">Load</button>
          <button class="mini-action-btn" data-delete-preset="${p.id}" title="Delete">✕</button>
        </div>
      </div>`
      )
      .join('');

    return `
      <div class="setting-card">
        <div class="setting-label">${t.savePreset}</div>
        <div style="display:flex; gap:6px;">
          <input id="new-preset-name" class="styled-input" type="text" placeholder="${t.presetNamePlaceholder}" />
          <button id="save-preset-btn" class="primary-btn">+</button>
        </div>
      </div>
      <div class="setting-card" style="gap:6px;">
        ${presetRows}
      </div>
    `;
  }

  if (state.sidebarTab === 'trainer') {
    const tr = state.speedTrainer;
    const mb = state.mutedBars;
    return `
      <div class="setting-card">
        <div class="setting-row">
          <div>
            <div class="setting-label" style="color:var(--accent); font-weight:700;">Muted-Bars Pocket Trainer</div>
            <div class="setting-sublabel">Play N bars, mute M bars to test internal time</div>
          </div>
          <label class="switch">
            <input id="toggle-muted-bars" type="checkbox" ${mb.enabled ? 'checked' : ''} />
            <span class="switch-slider"></span>
          </label>
        </div>
        <div class="denom-pills" style="border-bottom:none; padding:2px 0 0; margin-bottom:0;">
          ${([
            [2, 2],
            [3, 1],
            [4, 2],
            [4, 4],
          ] as const)
            .map(
              ([p, m]) =>
                `<button class="denom-pill ${mb.playBars === p && mb.muteBars === m ? 'selected' : ''}" data-muted-preset="${p},${m}">${p} / ${m}</button>`
            )
            .join('')}
        </div>
        <div class="setting-row">
          <span class="setting-label">Play bars</span>
          <input id="muted-play-bars" class="styled-input" style="width:82px;" type="number" min="1" max="32" value="${mb.playBars}" />
        </div>
        <div class="setting-row">
          <span class="setting-label">Mute bars</span>
          <input id="muted-mute-bars" class="styled-input" style="width:82px;" type="number" min="1" max="32" value="${mb.muteBars}" />
        </div>
      </div>

      <div class="setting-card">
        <div class="setting-row">
          <div>
            <div class="setting-label">${t.speedTrainer}</div>
            <div class="setting-sublabel">${t.enableSpeedTrainer}</div>
          </div>
          <label class="switch">
            <input id="toggle-trainer" type="checkbox" ${tr.enabled ? 'checked' : ''} />
            <span class="switch-slider"></span>
          </label>
        </div>
        <div class="setting-row">
          <span class="setting-label">${t.startBpm}</span>
          <input id="trainer-start-bpm" class="styled-input" style="width:82px;" type="number" min="1" max="800" value="${tr.startBpm}" />
        </div>
        <div class="setting-row">
          <span class="setting-label">${t.targetBpm}</span>
          <input id="trainer-target-bpm" class="styled-input" style="width:82px;" type="number" min="1" max="800" value="${tr.targetBpm}" />
        </div>
        <div class="setting-row">
          <span class="setting-label">${t.stepBpm}</span>
          <input id="trainer-step-bpm" class="styled-input" style="width:82px;" type="number" min="1" max="50" value="${tr.stepBpm}" />
        </div>
        <div class="setting-row">
          <span class="setting-label">${t.everyBars}</span>
          <input id="trainer-every-bars" class="styled-input" style="width:82px;" type="number" min="1" max="64" value="${tr.everyBars}" />
        </div>
      </div>

      <div class="setting-card">
        <div class="setting-row">
          <span class="setting-label">${t.swing} (÷2 / ÷4 / Ride)</span>
          <span class="setting-sublabel" id="swing-val-label">${state.swing}%</span>
        </div>
        <input
          id="swing-slider"
          class="teal-range"
          type="range"
          min="50"
          max="75"
          value="${state.swing}"
          style="--val: ${((state.swing - 50) / 25) * 100}%"
        />
      </div>
    `;
  }

  // Default: Settings Tab (100% Soundbrenner settings + Floating Window controls)
  const channelLabels = [t.accent1Sound, t.accent2Sound, t.accent3Sound];
  const channelsHtml = state.accentChannels
    .map((ch, idx) => {
      const optionsHtml = [
        ...SOUND_OPTIONS.map(
          (opt) =>
            `<option value="${opt.id}" ${ch.sound === opt.id ? 'selected' : ''}>${opt.label}</option>`
        ),
        ch.customName
          ? `<option value="custom" ${ch.sound === 'custom' ? 'selected' : ''}>Custom: ${escapeHtml(
              ch.customName
            )}</option>`
          : '',
      ].join('');

      const activeSoundName =
        ch.sound === 'custom' && ch.customName
          ? ch.customName
          : SOUND_OPTIONS.find((s) => s.id === ch.sound)?.label ?? 'Woodblock';

      return `
        <div class="setting-card">
          <div class="setting-row">
            <div>
              <div class="setting-label">${channelLabels[idx]}</div>
              <div class="setting-sublabel">${escapeHtml(activeSoundName)} (${ch.volume}%)</div>
            </div>
            <div style="display:flex; gap:4px;">
              <button class="mini-action-btn" data-preview-ch="${idx}" title="Preview sound">♪</button>
              <label class="mini-action-btn" style="cursor:pointer;">
                ${t.uploadCustomWav}
                <input type="file" accept="audio/*" data-upload-ch="${idx}" style="display:none;" />
              </label>
            </div>
          </div>
          <select class="styled-select" data-sound-ch="${idx}">
            ${optionsHtml}
          </select>
          <div class="volume-row">
            <input
              type="range"
              class="teal-range"
              min="0"
              max="100"
              step="1"
              value="${ch.volume}"
              data-vol-ch="${idx}"
              style="--val: ${ch.volume}%"
              aria-label="Accent ${idx + 1} volume"
            />
          </div>
        </div>
      `;
    })
    .join('');

  return `
    <div class="setting-card">
      <div class="setting-row">
        <span class="setting-label">${t.startCountIn}</span>
        <label class="switch">
          <input id="toggle-count-in" type="checkbox" ${state.startCountIn ? 'checked' : ''} />
          <span class="switch-slider"></span>
        </label>
      </div>
      <div class="setting-row">
        <span class="setting-label">${t.pendulumMode}</span>
        <label class="switch">
          <input id="toggle-pendulum" type="checkbox" ${state.pendulumMode ? 'checked' : ''} />
          <span class="switch-slider"></span>
        </label>
      </div>
      <div class="setting-row">
        <span class="setting-label">${t.flashAccentMarkers}</span>
        <label class="switch">
          <input
            id="toggle-flash-accents"
            type="checkbox"
            ${state.flashAccentMarkers || state.pendulumMode ? 'checked' : ''}
            ${state.pendulumMode ? 'disabled' : ''}
          />
          <span class="switch-slider"></span>
        </label>
      </div>
      <div class="setting-row">
        <span class="setting-label">${t.flashScreen}</span>
        <label class="switch">
          <input id="toggle-flash-screen" type="checkbox" ${state.flashScreen ? 'checked' : ''} />
          <span class="switch-slider"></span>
        </label>
      </div>
      <div class="setting-row">
        <span class="setting-label">${t.flashNumbers}</span>
        <label class="switch">
          <input id="toggle-flash-numbers" type="checkbox" ${state.flashNumbers ? 'checked' : ''} />
          <span class="switch-slider"></span>
        </label>
      </div>
    </div>

    <div class="setting-card">
      <div class="setting-row">
        <span class="setting-label">${t.theme}</span>
      </div>
      <select id="select-theme" class="styled-select">
        <option value="system" ${state.theme === 'system' ? 'selected' : ''}>${t.themeSystem}</option>
        <option value="dark" ${state.theme === 'dark' ? 'selected' : ''}>${t.themeDark}</option>
        <option value="light" ${state.theme === 'light' ? 'selected' : ''}>${t.themeLight}</option>
      </select>

      <div class="setting-row" style="margin-top:4px;">
        <span class="setting-label">${t.language}</span>
      </div>
      <select id="select-language" class="styled-select">
        ${LANGUAGE_OPTIONS.map(
          (l) => `<option value="${l.code}" ${state.language === l.code ? 'selected' : ''}>${l.label}</option>`
        ).join('')}
      </select>
    </div>

    ${channelsHtml}

    <div class="setting-card">
      <div class="setting-label" style="color:var(--accent); font-weight:700;">${t.floatingWindow}</div>
      <div class="setting-row">
        <span class="setting-label">${t.alwaysOnTop}</span>
        <label class="switch">
          <input id="toggle-aot" type="checkbox" ${state.alwaysOnTop ? 'checked' : ''} />
          <span class="switch-slider"></span>
        </label>
      </div>
      <div class="setting-row">
        <span class="setting-label">${t.opacity} (Ghost)</span>
        <span class="setting-sublabel" id="opacity-value-label">${state.opacity}%</span>
      </div>
      <input
        id="opacity-slider"
        class="teal-range"
        type="range"
        min="25"
        max="95"
        value="${state.opacity}"
        style="--val: ${((state.opacity - 25) / 70) * 100}%"
      />
      <div class="setting-label" style="margin-top:4px; font-size:11.5px;">${t.globalHotkeys}</div>
      <div class="hotkey-grid">
        <span>Play / Pause</span><span class="kbd">Ctrl+Alt+Space</span>
        <span>Tap Tempo</span><span class="kbd">Ctrl+Alt+T</span>
        <span>BPM +/- 1</span><span class="kbd">Ctrl+Alt+↑/↓</span>
        <span>Mini Bar</span><span class="kbd">Ctrl+Alt+M</span>
        <span>Ghost Click-Through</span><span class="kbd">Ctrl+Alt+G</span>
      </div>
    </div>

    <div class="setting-card">
      <div class="setting-row">
        <div>
          <div class="setting-label" style="color:var(--accent); font-weight:700;">App Updates</div>
          <div class="setting-sublabel">${escapeHtml(updateMessage || `Current version: v${appVersion}`)}</div>
        </div>
      </div>
      <div style="display:flex; gap:6px;">
        <button id="btn-check-update" class="mini-action-btn" style="flex:1; padding:7px 10px;" ${updateBusy ? 'disabled' : ''}>
          ${updateBusy ? 'Working...' : 'Check for Updates'}
        </button>
        ${
          updateCheckResult?.has_update && updateCheckResult.download_url
            ? `<button id="btn-install-update" class="primary-btn" style="flex:1;" ${updateBusy ? 'disabled' : ''}>
                Update to v${escapeHtml(updateCheckResult.latest_version)}
              </button>`
            : ''
        }
      </div>
    </div>
  `;
}

function escapeHtml(str: string): string {
  return str
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function renderApp(): void {
  const root = document.getElementById('app');
  if (!root) return;

  const prevSidebarScrollTop = root.querySelector('.sidebar-scroll')?.scrollTop ?? 0;
  const prevPopoverScrollTop = root.querySelector('.popover-menu.open')?.scrollTop ?? 0;

  const t = getTranslations(state.language);
  const shellOpacityStyle = `style="opacity:${state.clickThrough ? state.opacity / 100 : 1}"`;
  const activePattern: RhythmPattern = state.rhythmPattern ?? (state.jazzRide ? 'jazz_ride' : 'even');

  const subdivisionGridItems = [1, 2, 3, 4, 5, 6, 7, 8]
    .map((n) => {
      const label = n === 1 ? '♩' : `÷${n}`;
      return `<button class="denom-pill ${activePattern === 'even' && state.subdivision === n ? 'selected' : ''}" data-pick-sub="${n}" title="${
        n === 1 ? t.noSubdivision : `${t.divideBy} ${n}`
      }">${label}</button>`;
    })
    .join('');

  const genreGroups: {
    heading: string;
    items: { id: RhythmPattern; label: string; title: string }[];
  }[] = [
    {
      heading: 'Jazz',
      items: [
        { id: 'jazz_ride', label: 'Jazz Ride', title: 'Spang-a-lang (1 · 2a · 3 · 4a)' },
        { id: 'upbeats', label: 'Upbeats', title: 'Off-beat only (· &)' },
      ],
    },
    {
      heading: 'Blues & Rock',
      items: [
        { id: 'triplet_shuffle', label: 'Blues Shuffle', title: 'Triplet shuffle (1 · a)' },
        { id: 'rock_8ths', label: 'Rock 8ths', title: 'Straight driving 8th notes' },
      ],
    },
    {
      heading: 'Latin (Salsa & Bossa)',
      items: [
        { id: 'bossa_nova', label: 'Bossa Nova', title: 'Brazilian Bossa Nova clave' },
        { id: 'son_clave', label: 'Son Clave', title: 'Salsa 3-2 Son clave' },
        { id: 'rumba_clave', label: 'Rumba Clave', title: 'Salsa 3-2 Rumba clave' },
      ],
    },
    {
      heading: 'Funk & Soul',
      items: [
        { id: 'dotted_8th', label: 'Dotted 8th', title: 'Dotted 8th + 16th (1 · · a)' },
        { id: 'funk_sync', label: 'Funk 16ths', title: 'Syncopated Funk 16th groove' },
      ],
    },
  ];

  const badgeMap: Partial<Record<RhythmPattern, string>> = {
    jazz_ride: `RIDE ${state.swing}%`,
    upbeats: `UP ${state.swing}%`,
    triplet_shuffle: 'SHUF',
    rock_8ths: 'ROCK',
    bossa_nova: 'BOSSA',
    son_clave: 'SON',
    rumba_clave: 'RUMBA',
    dotted_8th: 'DOT 8',
    funk_sync: 'FUNK',
  };
  const patternBadge =
    badgeMap[activePattern] ?? (state.swing > 50 ? `SW ${state.swing}%` : '');

  const timeSigItems = Array.from({ length: 18 }, (_, i) => i + 1)
    .map(
      (n) => `<button class="popover-item ${state.beats === n ? 'selected' : ''}" data-pick-beats="${n}">
        <span>${n} ${n === 1 ? t.beat : t.beats}</span>
        <span>${n}/${state.denominator}</span>
      </button>`
    )
    .join('');

  root.innerHTML = `
    <div id="screen-flash" class="screen-flash-layer"></div>
    <div id="app-shell" class="app-shell mode-${state.windowMode} ${state.clickThrough ? 'ghost-mode' : ''}" ${shellOpacityStyle}>
      <!-- Full Tactile Hardware Column -->
      <section class="metronome-column" aria-label="Metronome">
        <header class="hardware-header" id="drag-header" data-tauri-drag-region>
          <div class="brand-group">
            ${getPixelWordmarkSvg()}
          </div>
          <div class="window-actions">
            ${
              state.alwaysOnTop
                ? `<button id="btn-ghost" class="icon-btn ${state.clickThrough ? 'active' : ''}" title="${
                    state.clickThrough
                      ? 'Exit Click-Through Ghost Mode (Ctrl+Alt+G)'
                      : `${t.clickThrough} (Ctrl+Alt+G)`
                  }" aria-label="${state.clickThrough ? 'Unlock Ghost Mode' : 'Enable Ghost Mode'}">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 10h.01"/><path d="M15 10h.01"/><path d="M12 2a8 8 0 0 0-8 8v12l3-3 2.5 2.5L12 19l2.5 2.5L17 19l3 3V10a8 8 0 0 0-8-8z"/></svg>
                  </button>`
                : ''
            }
            ${
              !state.clickThrough
                ? `<button id="btn-pin" class="icon-btn ${state.alwaysOnTop ? 'active' : ''}" title="${t.alwaysOnTop}">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>
                  </button>`
                : ''
            }
            <button id="btn-mini" class="icon-btn" title="${t.miniMode} (Ctrl+Alt+M)">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="4" width="19" height="16" rx="2.5"/><rect x="11.5" y="12.5" width="7.5" height="5" rx="1.2" fill="currentColor" stroke="none"/></svg>
            </button>
            <button id="btn-toggle-sidebar" class="icon-btn ${state.windowMode === 'expanded' ? 'active' : ''}" title="${
    state.windowMode === 'expanded' ? 'Collapse settings panel' : t.settings
  }">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
              ${updateCheckResult?.has_update ? '<span class="update-dot"></span>' : ''}
            </button>
            <button id="btn-tray" class="icon-btn" title="Minimize to tray">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><line x1="5" y1="12" x2="19" y2="12"/></svg>
            </button>
            <button id="btn-close" class="icon-btn danger" title="Close">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
        </header>

        <div class="control-deck">
          <div id="flash-number-bg" class="flash-number-bg">1</div>

          <!-- Top OLED Deck -->
          <div class="oled-row">
            <button id="btn-subdivision" class="deck-square-btn" aria-label="Change subdivision">
              ${getSubdivisionIconSvg(
                activePattern === 'triplet_shuffle'
                  ? 3
                  : activePattern === 'dotted_8th' ||
                    activePattern === 'bossa_nova' ||
                    activePattern === 'son_clave' ||
                    activePattern === 'rumba_clave' ||
                    activePattern === 'funk_sync'
                  ? 4
                  : activePattern !== 'even'
                  ? 2
                  : state.subdivision
              )}
              ${patternBadge ? `<span class="sub-badge">${patternBadge}</span>` : ''}
            </button>

            <div class="oled-screen" id="oled-screen" title="Scroll mouse wheel to adjust BPM (Shift+wheel ±10)">
              <button id="btn-bpm-dec" class="oled-step-btn" aria-label="Decrease BPM">−</button>
              <div class="oled-center">
                <span id="tempo-marking" class="tempo-marking">${getTempoMarking(state.bpm)}</span>
                ${
                  isEditingBpm
                    ? `<input id="bpm-inline-input" class="bpm-inline-input" type="text" inputmode="numeric" value="${state.bpm}" aria-label="BPM value" />`
                    : `<button id="bpm-display-btn" class="bpm-display-btn" title="Click to type BPM">${state.bpm}</button>`
                }
                <div class="oled-subrow">
                  <span>${t.bpm}</span>
                  <span id="oled-status-badge" class="oled-badge" style="display:${
                    state.speedTrainer.enabled || state.mutedBars.enabled || isCountInActive ? 'inline-block' : 'none'
                  };">${
                    isCountInActive
                      ? t.countInBadge
                      : state.mutedBars.enabled
                      ? `MUTE ${state.mutedBars.playBars}/${state.mutedBars.muteBars}`
                      : `${t.barLabel} ${currentBarNumber} → ${state.speedTrainer.targetBpm}`
                  }</span>
                </div>
              </div>
              <button id="btn-bpm-inc" class="oled-step-btn" aria-label="Increase BPM">+</button>
            </div>

            <button id="btn-timesig" class="deck-square-btn" aria-label="Change time signature">
              <span class="ts-text">${state.beats}/${state.denominator}</span>
            </button>
          </div>

          <!-- Compact Subdivision & Genre Patterns Popover -->
          <div id="popover-subdivision" class="popover-menu left ${activePopover === 'subdivision' ? 'open' : ''}">
            <div class="popover-section-title">Subdivision</div>
            <div class="denom-pills">
              ${subdivisionGridItems}
            </div>
            <div class="popover-section-title" style="display:flex; justify-content:space-between;">
              <span>${t.swing}</span>
              <span id="pop-swing-val">${state.swing}%</span>
            </div>
            <div class="denom-pills" style="border-bottom:none; padding-bottom:3px; margin-bottom:1px;">
              ${([50, 58, 66, 72] as const)
                .map(
                  (sw) =>
                    `<button class="denom-pill ${state.swing === sw ? 'selected' : ''}" data-pick-swing="${sw}">${sw}%</button>`
                )
                .join('')}
            </div>
            <div style="padding:1px 2px 4px;">
              <input
                id="pop-swing-slider"
                class="teal-range"
                style="width:100%; height:14px; --val: ${((state.swing - 50) / 25) * 100}%"
                type="range"
                min="50"
                max="75"
                value="${state.swing}"
              />
            </div>
            <div class="popover-section-title" style="display:flex; justify-content:space-between;">
              <span>Off-beat vol</span>
              <span id="pop-offbeat-val">${state.offbeatVolume}%</span>
            </div>
            <div style="padding:1px 2px 6px; border-bottom:1px solid var(--card-border); margin-bottom:4px;">
              <input
                id="pop-offbeat-slider"
                class="teal-range"
                style="width:100%; height:14px; --val: ${state.offbeatVolume}%"
                type="range"
                min="0"
                max="100"
                value="${state.offbeatVolume}"
              />
            </div>
            ${genreGroups
              .map(
                (g) => `
              <div class="popover-section-title">${g.heading}</div>
              <div class="pattern-pills">
                ${g.items
                  .map(
                    (p) =>
                      `<button class="denom-pill ${activePattern === p.id ? 'selected' : ''}" data-pick-pattern="${p.id}" title="${p.title}">${p.label}</button>`
                  )
                  .join('')}
              </div>`
              )
              .join('')}
          </div>

          <!-- Time Signature Popover -->
          <div id="popover-timesig" class="popover-menu right ${activePopover === 'timesig' ? 'open' : ''}">
            <div class="popover-section-title">${t.denominator}</div>
            <div class="denom-pills">
              ${([2, 4, 8, 16] as const)
                .map(
                  (d) =>
                    `<button class="denom-pill ${state.denominator === d ? 'selected' : ''}" data-pick-denom="${d}">/${d}</button>`
                )
                .join('')}
            </div>
            <div class="popover-section-title">${t.beats} (1–18)</div>
            ${timeSigItems}
          </div>

          <!-- Compact Horizontal BPM Jog-Strip + Tap Tempo -->
          <div class="tempo-strip-row">
            <div class="jog-strip-recess">
              <div id="jog-strip" class="jog-strip" title="Drag left/right or scroll to adjust BPM (Shift for fast)">
                <div id="jog-strip-ticks" class="jog-strip-ticks" style="background-position-x: ${wheelAngleDeg}px"></div>
                <div class="jog-strip-needle"></div>
              </div>
            </div>
            <button id="tap-btn" class="tap-pill-btn" aria-label="Tap tempo">${t.tap}</button>
          </div>
        </div>

        <!-- Play / Pause Hardware Pill -->
        <div class="play-module">
          <div class="play-recess">
            <button id="play-btn" class="play-btn ${isPlaying ? 'playing' : ''}" aria-pressed="${isPlaying}" aria-label="${
    isPlaying ? 'Pause metronome' : 'Play metronome'
  }">
              <svg width="24" height="16" viewBox="0 0 28 16" fill="currentColor">
                <polygon points="2,1 13,8 2,15"/>
                <rect x="17" y="1" width="3.5" height="14" rx="1"/>
                <rect x="23" y="1" width="3.5" height="14" rx="1"/>
              </svg>
            </button>
          </div>
        </div>

        <!-- Bottom LED Dot-Matrix Accent Markers -->
        <div class="accent-module">
          <div class="accent-bar" role="group" aria-label="Accent markers">
            ${renderAccentPadsHtml()}
            <div id="pendulum-beam" class="pendulum-beam ${isPlaying && state.pendulumMode ? 'visible' : ''}"></div>
          </div>
        </div>
      </section>

      <!-- Right Sidebar: Presets / Trainer / Settings -->
      <aside class="sidebar-column">
        <div class="sidebar-tabs">
          <button class="sidebar-tab-btn ${state.sidebarTab === 'presets' ? 'active' : ''}" data-tab="presets">${t.presets}</button>
          <button class="sidebar-tab-btn ${state.sidebarTab === 'trainer' ? 'active' : ''}" data-tab="trainer">${t.trainer}</button>
          <button class="sidebar-tab-btn ${state.sidebarTab === 'settings' ? 'active' : ''}" data-tab="settings">${t.settings}</button>
        </div>
        <div class="sidebar-scroll">
          ${renderSidebarContent()}
        </div>
      </aside>

      <!-- Compact Mini Floating Bar Mode -->
      <section class="mini-bar-view" aria-label="Mini Metronome">
        <div class="mini-top-row">
          <div id="mini-drag-handle" class="mini-drag-handle" data-tauri-drag-region title="Drag window">⋮⋮</div>
          <button id="mini-play-btn" class="mini-play-btn ${isPlaying ? 'playing' : ''}" title="Play / Pause">
            <svg width="16" height="14" viewBox="0 0 28 16" fill="currentColor">
              <polygon points="2,1 13,8 2,15"/>
              <rect x="17" y="1" width="3.5" height="14" rx="1"/>
              <rect x="23" y="1" width="3.5" height="14" rx="1"/>
            </svg>
          </button>
          <div class="mini-oled" id="mini-oled">
            <button id="mini-bpm-dec" class="oled-step-btn" style="height:30px; width:28px;">−</button>
            <span id="mini-bpm-num" class="mini-bpm-num">${state.bpm}</span>
            <span style="font-size:10px; color:var(--oled-muted);">${state.beats}/${state.denominator}</span>
            <button id="mini-bpm-inc" class="oled-step-btn" style="height:30px; width:28px;">+</button>
          </div>
          <button id="mini-tap-btn" class="mini-action-btn" style="height:36px; padding:0 10px;">${t.tap}</button>
          ${
            state.clickThrough
              ? `<button id="mini-btn-ghost" class="icon-btn active" title="Exit Click-Through Ghost Mode (Ctrl+Alt+G)" aria-label="Unlock Ghost Mode">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 10h.01"/><path d="M15 10h.01"/><path d="M12 2a8 8 0 0 0-8 8v12l3-3 2.5 2.5L12 19l2.5 2.5L17 19l3 3V10a8 8 0 0 0-8-8z"/></svg>
                </button>`
              : ''
          }
          <button id="mini-expand-btn" class="icon-btn" title="Expand full metronome">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>
          </button>
        </div>
        <div class="mini-led-strip">
          ${renderMiniLedStripHtml()}
          <div id="mini-pendulum-beam" class="pendulum-beam ${isPlaying && state.pendulumMode ? 'visible' : ''}"></div>
        </div>
      </section>
    </div>
  `;

  const nextSidebarScroll = root.querySelector('.sidebar-scroll');
  if (nextSidebarScroll && prevSidebarScrollTop > 0) {
    nextSidebarScroll.scrollTop = prevSidebarScrollTop;
  }
  const nextPopoverScroll = root.querySelector('.popover-menu.open');
  if (nextPopoverScroll && prevPopoverScrollTop > 0) {
    nextPopoverScroll.scrollTop = prevPopoverScrollTop;
  }

  bindEvents();
  syncGhostButtonRect();
}

function bindEvents(): void {
  // Window drag & header actions
  const appShell = document.getElementById('app-shell');
  appShell?.addEventListener('mousedown', (e) => {
    if (!state.clickThrough || e.button !== 0) return;
    if ((e.target as HTMLElement).closest('#btn-ghost, #mini-btn-ghost')) return;
    const rect = appShell.getBoundingClientRect();
    const border = 10;
    const nearEdge =
      e.clientX - rect.left <= border ||
      rect.right - e.clientX <= border ||
      e.clientY - rect.top <= border ||
      rect.bottom - e.clientY <= border;
    if (nearEdge) {
      e.preventDefault();
      void startNativeDrag();
    }
  });

  const dragHeader = document.getElementById('drag-header');
  dragHeader?.addEventListener('mousedown', (e) => {
    if ((e.target as HTMLElement).closest('button')) return;
    void startNativeDrag();
  });
  document.getElementById('mini-drag-handle')?.addEventListener('mousedown', () => {
    void startNativeDrag();
  });

  document.getElementById('btn-check-update')?.addEventListener('click', () => {
    void handleCheckUpdate(false);
  });
  document.getElementById('btn-install-update')?.addEventListener('click', () => {
    void handleInstallUpdate();
  });

  document.getElementById('btn-ghost')?.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleGhostMode();
  });
  document.getElementById('mini-btn-ghost')?.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleGhostMode();
  });
  document.getElementById('btn-pin')?.addEventListener('click', toggleAlwaysOnTop);
  document.getElementById('btn-mini')?.addEventListener('click', () => setWindowMode('mini'));
  document.getElementById('mini-expand-btn')?.addEventListener('click', () => setWindowMode('normal'));
  document.getElementById('btn-toggle-sidebar')?.addEventListener('click', () => {
    setWindowMode(state.windowMode === 'expanded' ? 'normal' : 'expanded');
  });
  document.getElementById('btn-tray')?.addEventListener('click', () => void minimizeToTray());
  document.getElementById('btn-close')?.addEventListener('click', () => void closeNativeWindow());

  // Play / Pause
  document.getElementById('play-btn')?.addEventListener('click', () => engine.toggle());
  document.getElementById('mini-play-btn')?.addEventListener('click', () => engine.toggle());

  // BPM steppers (click + hold to repeat)
  bindHoldStepper('btn-bpm-dec', -1);
  bindHoldStepper('btn-bpm-inc', 1);
  bindHoldStepper('mini-bpm-dec', -1);
  bindHoldStepper('mini-bpm-inc', 1);

  // Mouse wheel BPM scroll over OLED & Horizontal BPM Jog-Strip
  const handleBpmWheel = (e: WheelEvent) => {
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    const dir = e.deltaY < 0 ? 1 : -1;
    wheelAngleDeg += dir * 8;
    updateStripVisual(wheelAngleDeg);
    setBpm(state.bpm + dir * step);
  };
  document.getElementById('oled-screen')?.addEventListener('wheel', handleBpmWheel, { passive: false });
  document.getElementById('jog-strip')?.addEventListener('wheel', handleBpmWheel, { passive: false });
  document.getElementById('mini-oled')?.addEventListener('wheel', handleBpmWheel, { passive: false });

  // Direct BPM editing
  document.getElementById('bpm-display-btn')?.addEventListener('click', () => {
    isEditingBpm = true;
    renderApp();
    const inp = document.getElementById('bpm-inline-input') as HTMLInputElement | null;
    if (inp) {
      inp.focus();
      inp.select();
    }
  });

  const bpmInput = document.getElementById('bpm-inline-input') as HTMLInputElement | null;
  if (bpmInput) {
    const commit = () => {
      const parsed = parseInt(bpmInput.value.trim(), 10);
      isEditingBpm = false;
      if (!Number.isNaN(parsed)) {
        state.bpm = clampBpm(parsed);
        saveState();
      }
      renderApp();
    };
    bpmInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') commit();
      if (e.key === 'Escape') {
        isEditingBpm = false;
        renderApp();
      }
    });
    bpmInput.addEventListener('blur', commit);
  }

  // Horizontal BPM Jog-Strip scrubbing
  const stripEl = document.getElementById('jog-strip');
  if (stripEl) {
    let dragging = false;
    let lastX = 0;
    let accumPx = 0;

    stripEl.addEventListener('pointerdown', (e) => {
      dragging = true;
      lastX = e.clientX;
      accumPx = 0;
      stripEl.setPointerCapture(e.pointerId);
    });

    stripEl.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      lastX = e.clientX;

      wheelAngleDeg += dx;
      accumPx += dx;
      updateStripVisual(wheelAngleDeg);

      const pxPerBpm = e.shiftKey ? 1.5 : 4;
      const bpmDelta = Math.trunc(accumPx / pxPerBpm);
      if (bpmDelta !== 0) {
        accumPx -= bpmDelta * pxPerBpm;
        setBpm(state.bpm + bpmDelta);
      }
    });

    const stopDrag = () => {
      dragging = false;
    };
    stripEl.addEventListener('pointerup', stopDrag);
    stripEl.addEventListener('pointercancel', stopDrag);
  }

  // Tap Tempo
  document.getElementById('tap-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    triggerTap();
  });
  document.getElementById('mini-tap-btn')?.addEventListener('click', triggerTap);

  // Subdivision & Time Signature Popovers
  document.getElementById('btn-subdivision')?.addEventListener('click', (e) => {
    e.stopPropagation();
    activePopover = activePopover === 'subdivision' ? null : 'subdivision';
    renderApp();
  });
  document.getElementById('btn-timesig')?.addEventListener('click', (e) => {
    e.stopPropagation();
    activePopover = activePopover === 'timesig' ? null : 'timesig';
    renderApp();
  });

  document.querySelectorAll<HTMLElement>('[data-pick-pattern]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pattern = (btn.dataset.pickPattern as RhythmPattern) || 'even';
      state.rhythmPattern = pattern;
      state.jazzRide = pattern === 'jazz_ride';
      if ((pattern === 'jazz_ride' || pattern === 'upbeats') && state.swing <= 50) {
        state.swing = 66;
      } else if (
        pattern === 'rock_8ths' ||
        pattern === 'bossa_nova' ||
        pattern === 'son_clave' ||
        pattern === 'rumba_clave' ||
        pattern === 'dotted_8th'
      ) {
        state.swing = 50;
      }
      saveState();
      renderApp();
    });
  });

  document.querySelectorAll<HTMLElement>('[data-pick-sub]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.rhythmPattern = 'even';
      state.jazzRide = false;
      state.subdivision = Number(btn.dataset.pickSub) || 1;
      saveState();
      renderApp();
    });
  });

  document.querySelectorAll<HTMLElement>('[data-pick-swing]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sw = Number(btn.dataset.pickSwing) || 50;
      state.swing = sw;
      if (sw > 50 && state.rhythmPattern === 'even' && state.subdivision === 1) {
        state.subdivision = 2;
      }
      saveState();
      renderApp();
    });
  });

  document.getElementById('pop-swing-slider')?.addEventListener('input', (e) => {
    const rng = e.target as HTMLInputElement;
    const sw = Number(rng.value);
    state.swing = sw;
    if (sw > 50 && state.rhythmPattern === 'even' && state.subdivision === 1) {
      state.subdivision = 2;
    }
    rng.style.setProperty('--val', `${((sw - 50) / 25) * 100}%`);
    const lbl = document.getElementById('pop-swing-val');
    if (lbl) lbl.textContent = `${sw}%`;
    document.querySelectorAll<HTMLElement>('[data-pick-swing]').forEach((pill) => {
      pill.classList.toggle('selected', Number(pill.dataset.pickSwing) === sw);
    });
    const subBadge = document.querySelector('#btn-subdivision .sub-badge');
    if (subBadge) {
      subBadge.textContent =
        state.rhythmPattern === 'jazz_ride'
          ? `RIDE ${sw}%`
          : state.rhythmPattern === 'upbeats'
          ? `UP ${sw}%`
          : `SW ${sw}%`;
    }
    saveState();
  });

  document.getElementById('pop-offbeat-slider')?.addEventListener('input', (e) => {
    const rng = e.target as HTMLInputElement;
    const vol = Number(rng.value);
    state.offbeatVolume = vol;
    rng.style.setProperty('--val', `${vol}%`);
    const lbl = document.getElementById('pop-offbeat-val');
    if (lbl) lbl.textContent = `${vol}%`;
    saveState();
  });

  document.querySelectorAll<HTMLElement>('[data-pick-beats]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activePopover = null;
      setBeats(Number(btn.dataset.pickBeats) || 4);
    });
  });

  document.querySelectorAll<HTMLElement>('[data-pick-denom]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const denom = Number(btn.dataset.pickDenom) as 2 | 4 | 8 | 16;
      state.denominator = denom;
      saveState();
      renderApp();
    });
  });

  // Accent Marker Pads
  document.querySelectorAll<HTMLElement>('[data-accent-idx]').forEach((pad) => {
    pad.addEventListener('click', () => {
      const idx = Number(pad.dataset.accentIdx);
      cycleAccent(idx);
    });
  });

  // Sidebar Tabs
  document.querySelectorAll<HTMLElement>('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.sidebarTab = btn.dataset.tab as 'settings' | 'presets' | 'trainer';
      saveState();
      renderApp();
    });
  });

  // Settings Toggles
  document.getElementById('toggle-count-in')?.addEventListener('change', (e) => {
    state.startCountIn = (e.target as HTMLInputElement).checked;
    saveState();
  });

  document.getElementById('toggle-pendulum')?.addEventListener('change', (e) => {
    state.pendulumMode = (e.target as HTMLInputElement).checked;
    if (state.pendulumMode) {
      state.flashAccentMarkers = true;
      if (isPlaying) startPendulumLoop();
    } else {
      stopPendulumLoop();
    }
    saveState();
    renderApp();
  });

  document.getElementById('toggle-flash-accents')?.addEventListener('change', (e) => {
    state.flashAccentMarkers = (e.target as HTMLInputElement).checked;
    saveState();
  });

  document.getElementById('toggle-flash-screen')?.addEventListener('change', (e) => {
    state.flashScreen = (e.target as HTMLInputElement).checked;
    saveState();
  });

  document.getElementById('toggle-flash-numbers')?.addEventListener('change', (e) => {
    state.flashNumbers = (e.target as HTMLInputElement).checked;
    saveState();
  });

  document.getElementById('select-theme')?.addEventListener('change', (e) => {
    state.theme = (e.target as HTMLSelectElement).value as ThemeMode;
    saveState();
    applyTheme();
  });

  document.getElementById('select-language')?.addEventListener('change', (e) => {
    state.language = (e.target as HTMLSelectElement).value as LanguageCode;
    saveState();
    renderApp();
  });

  // Accent Sound Channels (Dropdowns, Volume Sliders, Preview, Custom WAV Upload)
  document.querySelectorAll<HTMLSelectElement>('[data-sound-ch]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const idx = Number(sel.dataset.soundCh) as 0 | 1 | 2;
      state.accentChannels[idx].sound = sel.value as SoundId;
      saveState();
      engine.previewChannel(idx);
      renderApp();
    });
  });

  document.querySelectorAll<HTMLInputElement>('[data-vol-ch]').forEach((rng) => {
    rng.addEventListener('input', () => {
      const idx = Number(rng.dataset.volCh) as 0 | 1 | 2;
      const vol = Number(rng.value);
      state.accentChannels[idx].volume = vol;
      rng.style.setProperty('--val', `${vol}%`);
      saveState();
    });
    rng.addEventListener('change', () => renderApp());
  });

  document.querySelectorAll<HTMLElement>('[data-preview-ch]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.previewCh) as 0 | 1 | 2;
      engine.previewChannel(idx);
    });
  });

  document.querySelectorAll<HTMLInputElement>('[data-upload-ch]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const idx = Number(inp.dataset.uploadCh) as 0 | 1 | 2;
      const file = inp.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        const dataUrl = String(reader.result || '');
        if (!dataUrl) return;
        try {
          await engine.loadCustomSound(idx, dataUrl);
          state.accentChannels[idx].sound = 'custom';
          state.accentChannels[idx].customName = file.name;
          state.accentChannels[idx].customDataUrl = dataUrl;
          saveState();
          engine.previewChannel(idx);
          renderApp();
        } catch {
          // Ignore invalid audio file
        }
      };
      reader.readAsDataURL(file);
    });
  });

  // Floating Window Controls
  document.getElementById('toggle-aot')?.addEventListener('change', () => toggleAlwaysOnTop());
  document.getElementById('opacity-slider')?.addEventListener('input', (e) => {
    const rng = e.target as HTMLInputElement;
    const val = Number(rng.value);
    rng.style.setProperty('--val', `${((val - 25) / 70) * 100}%`);
    setOpacity(val);
  });

  // Presets Tab
  document.getElementById('save-preset-btn')?.addEventListener('click', () => {
    const inp = document.getElementById('new-preset-name') as HTMLInputElement | null;
    const name = inp?.value.trim() || `${state.bpm} BPM (${state.beats}/${state.denominator})`;
    const item: PresetItem = {
      id: `preset-${Date.now()}`,
      name,
      bpm: state.bpm,
      beats: state.beats,
      denominator: state.denominator,
      subdivision: state.subdivision,
      jazzRide: state.rhythmPattern === 'jazz_ride',
      rhythmPattern: state.rhythmPattern,
      swing: state.swing,
      accents: [...state.accents],
    };
    state.presets.unshift(item);
    saveState();
    renderApp();
  });

  document.querySelectorAll<HTMLElement>('[data-load-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const found = state.presets.find((p) => p.id === btn.dataset.loadPreset);
      if (!found) return;
      state.bpm = clampBpm(found.bpm);
      state.beats = found.beats;
      state.denominator = found.denominator;
      state.subdivision = found.subdivision;
      state.rhythmPattern = found.rhythmPattern ?? (found.jazzRide ? 'jazz_ride' : 'even');
      state.jazzRide = state.rhythmPattern === 'jazz_ride';
      state.swing = found.swing;
      state.accents = [...found.accents];
      saveState();
      renderApp();
    });
  });

  document.querySelectorAll<HTMLElement>('[data-delete-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.presets = state.presets.filter((p) => p.id !== btn.dataset.deletePreset);
      saveState();
      renderApp();
    });
  });

  // Muted-Bars Pocket Trainer
  document.getElementById('toggle-muted-bars')?.addEventListener('change', (e) => {
    state.mutedBars.enabled = (e.target as HTMLInputElement).checked;
    saveState();
    renderApp();
  });
  document.querySelectorAll<HTMLElement>('[data-muted-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [p, m] = (btn.dataset.mutedPreset || '2,2').split(',').map(Number);
      state.mutedBars.playBars = Math.max(1, p || 2);
      state.mutedBars.muteBars = Math.max(1, m || 2);
      state.mutedBars.enabled = true;
      saveState();
      renderApp();
    });
  });
  document.getElementById('muted-play-bars')?.addEventListener('change', (e) => {
    state.mutedBars.playBars = Math.max(1, Math.min(32, Number((e.target as HTMLInputElement).value) || 1));
    saveState();
    renderApp();
  });
  document.getElementById('muted-mute-bars')?.addEventListener('change', (e) => {
    state.mutedBars.muteBars = Math.max(1, Math.min(32, Number((e.target as HTMLInputElement).value) || 1));
    saveState();
    renderApp();
  });

  // Speed Trainer & Swing Tab
  document.getElementById('toggle-trainer')?.addEventListener('change', (e) => {
    state.speedTrainer.enabled = (e.target as HTMLInputElement).checked;
    saveState();
    renderApp();
  });
  document.getElementById('trainer-start-bpm')?.addEventListener('change', (e) => {
    state.speedTrainer.startBpm = clampBpm(Number((e.target as HTMLInputElement).value));
    saveState();
  });
  document.getElementById('trainer-target-bpm')?.addEventListener('change', (e) => {
    state.speedTrainer.targetBpm = clampBpm(Number((e.target as HTMLInputElement).value));
    saveState();
  });
  document.getElementById('trainer-step-bpm')?.addEventListener('change', (e) => {
    state.speedTrainer.stepBpm = Math.max(1, Number((e.target as HTMLInputElement).value) || 1);
    saveState();
  });
  document.getElementById('trainer-every-bars')?.addEventListener('change', (e) => {
    state.speedTrainer.everyBars = Math.max(1, Number((e.target as HTMLInputElement).value) || 1);
    saveState();
  });
  document.getElementById('swing-slider')?.addEventListener('input', (e) => {
    const rng = e.target as HTMLInputElement;
    state.swing = Number(rng.value);
    rng.style.setProperty('--val', `${((state.swing - 50) / 25) * 100}%`);
    const lbl = document.getElementById('swing-val-label');
    if (lbl) lbl.textContent = `${state.swing}%`;
    saveState();
  });
}

function bindHoldStepper(id: string, delta: number): void {
  const btn = document.getElementById(id);
  if (!btn) return;
  let holdTimer: number | null = null;
  let repeatTimer: number | null = null;

  const stop = () => {
    if (holdTimer) window.clearTimeout(holdTimer);
    if (repeatTimer) window.clearInterval(repeatTimer);
    holdTimer = null;
    repeatTimer = null;
  };

  btn.addEventListener('pointerdown', () => {
    setBpm(state.bpm + delta);
    holdTimer = window.setTimeout(() => {
      repeatTimer = window.setInterval(() => setBpm(state.bpm + delta), 55);
    }, 340);
  });
  btn.addEventListener('pointerup', stop);
  btn.addEventListener('pointerleave', stop);
  btn.addEventListener('pointercancel', stop);
}

// Close popovers on outside click
document.addEventListener('click', (e) => {
  if (!activePopover) return;
  const target = e.target as HTMLElement;
  if (!target.closest('.popover-menu') && !target.closest('#btn-subdivision') && !target.closest('#btn-timesig')) {
    activePopover = null;
    renderApp();
  }
});

// Local keyboard shortcuts (when focused)
document.addEventListener('keydown', (e) => {
  if (isEditingBpm || (e.target as HTMLElement)?.tagName === 'INPUT') return;
  if (e.code === 'Space') {
    e.preventDefault();
    engine.toggle();
  } else if (e.key === 'Escape' && activePopover) {
    activePopover = null;
    renderApp();
  } else if (e.key === 't' || e.key === 'T') {
    triggerTap();
  } else if (e.key === 'ArrowUp' || e.key === '+') {
    setBpm(state.bpm + (e.shiftKey ? 10 : 1));
  } else if (e.key === 'ArrowDown' || e.key === '-') {
    setBpm(state.bpm - (e.shiftKey ? 10 : 1));
  }
});

// System theme reactivity
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (state.theme === 'system') applyTheme();
});

window.addEventListener('resize', () => syncGhostButtonRect());
if (typeof ResizeObserver !== 'undefined') {
  const ro = new ResizeObserver(() => syncGhostButtonRect());
  ro.observe(document.documentElement);
}

async function bootstrap(): Promise<void> {
  applyTheme();
  appVersion = await getNativeAppVersion();
  renderApp();

  // Restore persisted custom WAVs if present
  for (let i = 0; i < 3; i++) {
    const url = state.accentChannels[i].customDataUrl;
    if (url) {
      try {
        await engine.loadCustomSound(i, url);
      } catch {
        // ignore
      }
    }
  }

  // Sync initial floating window state with Tauri native backend
  await setNativeAlwaysOnTop(state.alwaysOnTop);
  await setNativeWindowMode(state.windowMode);
  if (state.clickThrough) {
    syncGhostButtonRect();
    await setNativeClickThrough(true);
  }

  // Register global hotkey & system tray event listeners from Rust
  await registerNativeListeners({
    onTogglePlay: () => engine.toggle(),
    onTapTempo: () => triggerTap(),
    onBpmDelta: (delta) => setBpm(state.bpm + delta),
    onToggleGhost: () => toggleGhostMode(),
    onToggleMini: () => setWindowMode(state.windowMode === 'mini' ? 'normal' : 'mini'),
    onToggleAlwaysOnTop: () => toggleAlwaysOnTop(),
    onCheckUpdate: () => {
      if (state.windowMode !== 'expanded') {
        setWindowMode('expanded');
      }
      state.sidebarTab = 'settings';
      void handleCheckUpdate(false);
    },
    onUpdateStatus: (ev) => {
      updateMessage = ev.message;
      renderApp();
    },
  });

  // Quiet background update check shortly after desktop launch
  if (isTauriRuntime()) {
    window.setTimeout(() => {
      void handleCheckUpdate(true);
    }, 3000);
  }
}

void bootstrap();
