import {
  ConvoySkinSet,
  GameSettings,
  LiverySelection,
  PayloadClass,
  WeatherOverride,
  WeatherType,
} from './types';

export const SETTINGS_STORAGE_KEY = 'kingpin_haul_settings_v1';
export const LOADOUT_STORAGE_KEY = 'kingpin_haul_loadout_v1';
export const LIVERY_STORAGE_KEY = 'kingpin_haul_livery_v1';
export const CONVOY_STORAGE_KEY = 'kingpin_haul_convoy_v1';

export interface LoadoutPreference {
  payloadClass: PayloadClass;
  weatherOverride: WeatherOverride | null; // null = use route default
}

export const DEFAULT_SETTINGS: GameSettings = {
  quality: 'high',
  dynamicResolution: true,
  showDrsBadge: false,
  showPerfOverlay:
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('perf') === '1',
};

export const DEFAULT_LOADOUT: LoadoutPreference = {
  payloadClass: 'standard',
  weatherOverride: null,
};

export const DEFAULT_LIVERY_SELECTION: LiverySelection = {
  tractorLiveryId: 'classic_copper',
  trailerLiveryId: 'classic_copper',
};

export function loadSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    const quality =
      parsed.quality === 'low' || parsed.quality === 'medium' || parsed.quality === 'high'
        ? parsed.quality
        : DEFAULT_SETTINGS.quality;
    return {
      quality,
      dynamicResolution:
        typeof parsed.dynamicResolution === 'boolean'
          ? parsed.dynamicResolution
          : DEFAULT_SETTINGS.dynamicResolution,
      showDrsBadge:
        typeof parsed.showDrsBadge === 'boolean'
          ? parsed.showDrsBadge
          : quality !== 'low' && DEFAULT_SETTINGS.showDrsBadge,
      showPerfOverlay:
        typeof parsed.showPerfOverlay === 'boolean'
          ? parsed.showPerfOverlay || DEFAULT_SETTINGS.showPerfOverlay
          : DEFAULT_SETTINGS.showPerfOverlay,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: GameSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLoadoutPreference(): LoadoutPreference {
  try {
    const raw = localStorage.getItem(LOADOUT_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_LOADOUT };
    const parsed = JSON.parse(raw) as Partial<LoadoutPreference>;
    const payloadClass =
      parsed.payloadClass === 'light' ||
      parsed.payloadClass === 'standard' ||
      parsed.payloadClass === 'heavy' ||
      parsed.payloadClass === 'oversize'
        ? parsed.payloadClass
        : 'standard';
    let weatherOverride: WeatherOverride | null = null;
    if (parsed.weatherOverride && typeof parsed.weatherOverride.type === 'string') {
      if (parsed.weatherOverride.type === 'random') {
        weatherOverride = { type: 'random' };
      } else if (
        parsed.weatherOverride.type === 'clear' ||
        parsed.weatherOverride.type === 'fog' ||
        parsed.weatherOverride.type === 'rain' ||
        parsed.weatherOverride.type === 'storm' ||
        parsed.weatherOverride.type === 'snow' ||
        parsed.weatherOverride.type === 'blizzard'
      ) {
        const wType = parsed.weatherOverride.type as WeatherType;
        weatherOverride = {
          type: wType,
          intensity:
            wType === 'clear'
              ? 0
              : Math.max(
                  0,
                  Math.min(
                    1,
                    Number(
                      (parsed.weatherOverride as { intensity?: number }).intensity ?? 0.65,
                    ),
                  ),
                ),
        };
      }
    }
    return { payloadClass, weatherOverride };
  } catch {
    return { ...DEFAULT_LOADOUT };
  }
}

export function saveLoadoutPreference(pref: LoadoutPreference): void {
  try {
    localStorage.setItem(LOADOUT_STORAGE_KEY, JSON.stringify(pref));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLiverySelection(): LiverySelection {
  try {
    const raw = localStorage.getItem(LIVERY_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_LIVERY_SELECTION };
    const parsed = JSON.parse(raw) as Partial<LiverySelection>;
    return {
      tractorLiveryId:
        typeof parsed.tractorLiveryId === 'string'
          ? parsed.tractorLiveryId
          : DEFAULT_LIVERY_SELECTION.tractorLiveryId,
      trailerLiveryId:
        typeof parsed.trailerLiveryId === 'string'
          ? parsed.trailerLiveryId
          : DEFAULT_LIVERY_SELECTION.trailerLiveryId,
      secondTrailerLiveryId:
        typeof parsed.secondTrailerLiveryId === 'string'
          ? parsed.secondTrailerLiveryId
          : undefined,
    };
  } catch {
    return { ...DEFAULT_LIVERY_SELECTION };
  }
}

export function saveLiverySelection(sel: LiverySelection): void {
  try {
    localStorage.setItem(LIVERY_STORAGE_KEY, JSON.stringify(sel));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCustomConvoys(): ConvoySkinSet[] {
  try {
    const raw = localStorage.getItem(CONVOY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ConvoySkinSet[];
    return Array.isArray(parsed)
      ? parsed.map((c) => ({ ...c, builtin: false }))
      : [];
  } catch {
    return [];
  }
}

export function saveCustomConvoys(sets: ConvoySkinSet[]): void {
  try {
    localStorage.setItem(CONVOY_STORAGE_KEY, JSON.stringify(sets));
  } catch {
    // Ignore storage quota errors
  }
}
