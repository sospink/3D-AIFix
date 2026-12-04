import type { ArchiveRecord, Asset, RepairRun } from '../types';
import type { StudioSessionState } from '../features/studio/StudioPage';

export const DEMO_SESSION_KEY = 'reform-demo-session-v1';
interface DemoSession {
  version: 1;
  assets: Asset[];
  activeRun: RepairRun;
  archives: ArchiveRecord[];
  studioSessions: Record<string, StudioSessionState>;
}
export function decodeDemoSession(json: string | null): DemoSession | null {
  try {
    const state = json && JSON.parse(json);
    if (!state || state.version !== 1 || !Array.isArray(state.assets) ||
        !state.assets.length || !state.activeRun?.assetId ||
        !Array.isArray(state.archives) || typeof state.studioSessions !== 'object') return null;
    const allowed = new Set(['HOLDER-002', 'LID-001', 'WEIGHT-003', 'CONTROL-004']);
    if (state.assets.some((asset: Asset) => !allowed.has(asset.id) || asset.localModelId ||
        typeof asset.repairGoal !== 'string' || !asset.bbox || !Number.isFinite(asset.bbox.x))) return null;
    if (!allowed.has(state.activeRun.assetId)) return null;
    return { ...state, assets: state.assets.map((asset: Asset) => ({
      ...asset, demoFailure: asset.id === 'CONTROL-004',
    })) };
  } catch { return null; }
}
export function encodeDemoSession(state: Omit<DemoSession, 'version'>): string {
  const assets = state.assets.filter((asset) => !asset.localModelId);
  const ids = new Set(assets.map((asset) => asset.id));
  return JSON.stringify({ ...state, version: 1, assets,
    studioSessions: Object.fromEntries(Object.entries(state.studioSessions).filter(([id]) => ids.has(id))) });
}
export function loadDemoSession() {
  try { return decodeDemoSession(window.sessionStorage.getItem(DEMO_SESSION_KEY)); }
  catch { return null; }
}
