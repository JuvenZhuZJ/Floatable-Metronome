export type AccentLevel = 0 | 1 | 2 | 3; // 0=Muted, 1=Low, 2=Medium, 3=High

export type ThemeMode = 'system' | 'dark' | 'light';

export type WindowMode = 'normal' | 'expanded' | 'mini';

export type LanguageCode =
  | 'en'
  | 'zh-CN'
  | 'hi'
  | 'es'
  | 'pt-BR'
  | 'fr'
  | 'de'
  | 'ja'
  | 'ko'
  | 'it'
  | 'ru'
  | 'tr'
  | 'zh-TW';

export type SoundId =
  | 'woodblock'
  | 'shaker_tambourine'
  | 'digital'
  | 'cowbell'
  | 'voice_count'
  | 'small_toad'
  | 'scandal'
  | 'knight'
  | 'klopfgeist'
  | 'kick'
  | 'snare'
  | 'hi_hat'
  | 'tom'
  | 'cymbal'
  | 'grave'
  | 'relleno'
  | 'slap_1'
  | 'slap_2'
  | 'escobilla'
  | 'jr_cowbell'
  | 'jr_tick'
  | 'jazz_walking_bass'
  | 'custom';

export interface SoundOption {
  id: SoundId;
  label: string;
}

export const SOUND_OPTIONS: SoundOption[] = [
  { id: 'woodblock', label: 'Woodblock' },
  { id: 'shaker_tambourine', label: 'Shaker & tambourine' },
  { id: 'digital', label: 'Digital' },
  { id: 'cowbell', label: 'Cowbell' },
  { id: 'voice_count', label: 'Voice count' },
  { id: 'small_toad', label: 'Small toad' },
  { id: 'scandal', label: 'Scandal' },
  { id: 'knight', label: 'Knight' },
  { id: 'klopfgeist', label: 'Klopfgeist' },
  { id: 'kick', label: 'Kick' },
  { id: 'snare', label: 'Snare' },
  { id: 'hi_hat', label: 'Hi-hat' },
  { id: 'tom', label: 'Tom' },
  { id: 'cymbal', label: 'Cymbal' },
  { id: 'grave', label: 'Grave' },
  { id: 'relleno', label: 'Relleno' },
  { id: 'slap_1', label: 'Slap 1' },
  { id: 'slap_2', label: 'Slap 2' },
  { id: 'escobilla', label: 'Escobilla' },
  { id: 'jr_cowbell', label: 'JR cowbell' },
  { id: 'jr_tick', label: 'JR tick' },
  { id: 'jazz_walking_bass', label: 'Jazz walking bass' },
];

export const LANGUAGE_OPTIONS: { code: LanguageCode; label: string }[] = [
  { code: 'en', label: 'English (en)' },
  { code: 'zh-CN', label: '中文（中国） (zh-CN)' },
  { code: 'hi', label: 'हिन्दी (hi)' },
  { code: 'es', label: 'Español (es)' },
  { code: 'pt-BR', label: 'Português (Brasil) (pt-BR)' },
  { code: 'fr', label: 'Français (fr)' },
  { code: 'de', label: 'Deutsch (de)' },
  { code: 'ja', label: '日本語 (ja)' },
  { code: 'ko', label: '한국어 (ko)' },
  { code: 'it', label: 'Italiano (it)' },
  { code: 'ru', label: 'Русский (ru)' },
  { code: 'tr', label: 'Türkçe (tr)' },
  { code: 'zh-TW', label: '中文（台灣） (zh-TW)' },
];

export interface AccentChannelConfig {
  sound: SoundId;
  volume: number; // 0..100
  customName?: string;
  customDataUrl?: string;
}

export interface SpeedTrainerConfig {
  enabled: boolean;
  startBpm: number;
  targetBpm: number;
  stepBpm: number;
  everyBars: number;
}

export interface MutedBarsConfig {
  enabled: boolean;
  playBars: number;
  muteBars: number;
}

export type RhythmPattern =
  | 'even'
  | 'jazz_ride'
  | 'upbeats'
  | 'triplet_shuffle'
  | 'rock_8ths'
  | 'bossa_nova'
  | 'son_clave'
  | 'rumba_clave'
  | 'dotted_8th'
  | 'funk_sync';

export interface PresetItem {
  id: string;
  name: string;
  bpm: number;
  beats: number;
  denominator: 2 | 4 | 8 | 16;
  subdivision: number; // 1..8
  jazzRide?: boolean;
  rhythmPattern?: RhythmPattern;
  swing: number; // 50..75
  accents: AccentLevel[];
}

export interface MetronomeState {
  bpm: number; // 1..800
  beats: number; // 1..18
  denominator: 2 | 4 | 8 | 16; // default 4
  subdivision: number; // 1..8 (1 = no subdivision)
  jazzRide: boolean; // legacy compatibility flag
  rhythmPattern: RhythmPattern;
  swing: number; // 50..75 (50 = straight)
  offbeatVolume: number; // 0..100
  accents: AccentLevel[];
  accentChannels: [AccentChannelConfig, AccentChannelConfig, AccentChannelConfig]; // index 0=Accent 1 (Low), 1=Accent 2 (Med), 2=Accent 3 (High)
  startCountIn: boolean;
  pendulumMode: boolean;
  flashAccentMarkers: boolean;
  flashScreen: boolean;
  flashNumbers: boolean;
  theme: ThemeMode;
  language: LanguageCode;
  alwaysOnTop: boolean;
  opacity: number; // 25..95 (applied in Ghost Mode)
  clickThrough: boolean;
  windowMode: WindowMode;
  sidebarTab: 'settings' | 'presets' | 'trainer';
  speedTrainer: SpeedTrainerConfig;
  mutedBars: MutedBarsConfig;
  presets: PresetItem[];
}

export const MIN_BPM = 1;
export const MAX_BPM = 800;

export function clampBpm(bpm: number): number {
  if (!Number.isFinite(bpm)) return 120;
  return Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(bpm)));
}

export function getTempoMarking(bpm: number): string {
  if (bpm <= 24) return 'Larghissimo';
  if (bpm <= 39) return 'Grave';
  if (bpm <= 54) return 'Largo';
  if (bpm <= 62) return 'Lento';
  if (bpm <= 67) return 'Larghetto';
  if (bpm <= 72) return 'Adagio';
  if (bpm <= 77) return 'Adagietto';
  if (bpm <= 91) return 'Andantino';
  if (bpm <= 104) return 'Andante moderato';
  if (bpm <= 112) return 'Moderato';
  if (bpm <= 119) return 'Allegretto';
  if (bpm <= 167) return 'Allegro';
  if (bpm <= 171) return 'Vivace';
  if (bpm <= 183) return 'Vivacissimo';
  if (bpm <= 199) return 'Presto';
  return 'Prestissimo';
}

export function createDefaultAccents(beats: number): AccentLevel[] {
  return Array.from({ length: beats }, (_, i) => (i === 0 ? 3 : 1));
}

export const DEFAULT_STATE: MetronomeState = {
  bpm: 120,
  beats: 4,
  denominator: 4,
  subdivision: 1,
  jazzRide: false,
  rhythmPattern: 'even',
  swing: 50,
  offbeatVolume: 65,
  accents: [3, 1, 1, 1],
  accentChannels: [
    { sound: 'woodblock', volume: 50 },
    { sound: 'woodblock', volume: 50 },
    { sound: 'woodblock', volume: 50 },
  ],
  startCountIn: false,
  pendulumMode: false,
  flashAccentMarkers: true,
  flashScreen: false,
  flashNumbers: false,
  theme: 'system',
  language: 'en',
  alwaysOnTop: true,
  opacity: 65,
  clickThrough: false,
  windowMode: 'expanded',
  sidebarTab: 'settings',
  speedTrainer: {
    enabled: false,
    startBpm: 90,
    targetBpm: 140,
    stepBpm: 5,
    everyBars: 4,
  },
  mutedBars: {
    enabled: false,
    playBars: 2,
    muteBars: 2,
  },
  presets: [
    {
      id: 'preset-rock-44',
      name: 'Standard 4/4 Groove',
      bpm: 120,
      beats: 4,
      denominator: 4,
      subdivision: 1,
      swing: 50,
      accents: [3, 1, 2, 1],
    },
    {
      id: 'preset-jazz-swing',
      name: 'Jazz Swing 4/4',
      bpm: 136,
      beats: 4,
      denominator: 4,
      subdivision: 2,
      swing: 66,
      accents: [1, 3, 1, 3],
    },
    {
      id: 'preset-compound-68',
      name: 'Compound 6/8',
      bpm: 110,
      beats: 6,
      denominator: 8,
      subdivision: 1,
      swing: 50,
      accents: [3, 1, 1, 2, 1, 1],
    },
    {
      id: 'preset-odd-78',
      name: 'Odd Meter 7/8 (2+2+3)',
      bpm: 130,
      beats: 7,
      denominator: 8,
      subdivision: 1,
      swing: 50,
      accents: [3, 1, 2, 1, 2, 1, 1],
    },
  ],
};
