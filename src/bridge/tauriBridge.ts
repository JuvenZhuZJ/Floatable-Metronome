import type { WindowMode } from '../types';

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__);
}

export interface UpdateCheckResult {
  current_version: string;
  latest_version: string;
  has_update: boolean;
  download_url: string | null;
  asset_name: string | null;
  release_url: string | null;
  notes: string;
}

export interface UpdateStatusEvent {
  stage: string;
  message: string;
}

export interface HotkeyHandlers {
  onTogglePlay: () => void;
  onTapTempo: () => void;
  onBpmDelta: (delta: number) => void;
  onToggleGhost: () => void;
  onToggleMini: () => void;
  onToggleAlwaysOnTop: () => void;
  onCheckUpdate: () => void;
  onUpdateStatus: (ev: UpdateStatusEvent) => void;
}

export async function getNativeAppVersion(): Promise<string> {
  if (!isTauriRuntime()) return '0.1.0-preview';
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<string>('get_app_version');
  } catch {
    return '0.1.0';
  }
}

export async function checkForNativeUpdate(githubToken?: string): Promise<UpdateCheckResult> {
  if (!isTauriRuntime()) {
    return {
      current_version: '0.1.0-preview',
      latest_version: '0.1.0-preview',
      has_update: false,
      download_url: null,
      asset_name: null,
      release_url: 'https://github.com/JuvenZhuZJ/Floatable-Metronome/releases',
      notes: 'In-app self-update runs in the Windows desktop .exe.',
    };
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return await invoke<UpdateCheckResult>('check_for_update', {
    githubToken: githubToken || null,
  });
}

export async function installNativeUpdate(
  downloadUrl: string,
  assetName: string,
  githubToken?: string
): Promise<void> {
  if (!isTauriRuntime()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('install_update', {
    downloadUrl,
    assetName,
    githubToken: githubToken || null,
  });
}

export async function setNativeAlwaysOnTop(enabled: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('set_always_on_top', { enabled });
  } catch {
    // ignore in non-tauri
  }
}

export async function setNativeOpacity(opacityPercent: number): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('set_window_opacity', { opacity: Math.min(1, Math.max(0.25, opacityPercent / 100)) });
  } catch {
    // ignore
  }
}

export async function setNativeClickThrough(enabled: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('set_click_through', { enabled });
  } catch {
    // ignore
  }
}

export async function setNativeGhostButtonRect(
  x: number,
  y: number,
  width: number,
  height: number
): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('set_ghost_button_rect', { x, y, width, height });
  } catch {
    // ignore
  }
}

export async function setNativeWindowMode(mode: WindowMode): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('set_window_mode', { mode });
  } catch {
    // ignore
  }
}

export async function triggerNativeMonitorFlash(intensity: number, color: string): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('trigger_monitor_flash', { intensity, color });
  } catch {
    // ignore
  }
}

export async function startNativeDrag(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().startDragging();
  } catch {
    // ignore
  }
}

export async function minimizeToTray(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('hide_to_tray');
  } catch {
    // ignore
  }
}

export async function closeNativeWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('quit_app');
  } catch {
    // ignore
  }
}

export async function registerNativeListeners(handlers: HotkeyHandlers): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const { listen } = await import('@tauri-apps/api/event');
    await listen('hotkey-toggle-play', () => handlers.onTogglePlay());
    await listen('hotkey-tap-tempo', () => handlers.onTapTempo());
    await listen<number>('hotkey-bpm-delta', (ev) => handlers.onBpmDelta(ev.payload ?? 0));
    await listen('hotkey-toggle-ghost', () => handlers.onToggleGhost());
    await listen('hotkey-toggle-mini', () => handlers.onToggleMini());
    await listen('tray-toggle-aot', () => handlers.onToggleAlwaysOnTop());
    await listen('tray-check-update', () => handlers.onCheckUpdate());
    await listen<UpdateStatusEvent>('update-status', (ev) => {
      if (ev.payload) handlers.onUpdateStatus(ev.payload);
    });
  } catch {
    // ignore
  }
}
