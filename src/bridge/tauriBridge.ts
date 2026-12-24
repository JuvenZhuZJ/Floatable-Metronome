import type { WindowMode } from '../types';

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__);
}

export interface HotkeyHandlers {
  onTogglePlay: () => void;
  onTapTempo: () => void;
  onBpmDelta: (delta: number) => void;
  onToggleGhost: () => void;
  onToggleMini: () => void;
  onToggleAlwaysOnTop: () => void;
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
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().close();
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
  } catch {
    // ignore
  }
}
