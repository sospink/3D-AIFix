import type { EvidenceOverview } from './evidenceCenterApi';

export const TX_HASH_PATTERN = /^0x[0-9a-f]{64}$/i;

export function normalizeTxHashInput(raw: string): string {
  const trimmed = raw.trim();
  return trimmed.startsWith('0X') ? `0x${trimmed.slice(2)}` : trimmed;
}

export function readInitialEvidenceTx(search: string, historyState: unknown): string {
  const fromQuery = normalizeTxHashInput(new URLSearchParams(search).get('tx') ?? '');
  if (TX_HASH_PATTERN.test(fromQuery)) return fromQuery.toLowerCase();
  if (historyState && typeof historyState === 'object' && 'evidenceTx' in historyState) {
    const candidate = normalizeTxHashInput(String((historyState as { evidenceTx?: unknown }).evidenceTx ?? ''));
    if (TX_HASH_PATTERN.test(candidate)) return candidate.toLowerCase();
  }
  return '';
}

export function formatEvidenceTime(iso?: string | null): { short: string; full: string } {
  if (!iso) return { short: '—', full: '' };
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return { short: '—', full: '' };
  const full = date.toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai', hour12: false });
  return { short: full.slice(0, 16), full };
}

export function chainStatusPresentation(chain?: EvidenceOverview['chain'] | null) {
  if (!chain) return { tone: 'is-pending', label: '正在连接链节点' };
  if (chain.status === 'ONLINE') {
    const scope = chain.chainId != null ? ` · Chain ${chain.chainId} / Group ${chain.groupId ?? '—'}` : '';
    return { tone: 'is-online', label: `节点在线${scope}` };
  }
  if (chain.status === 'DISABLED') return { tone: 'is-muted', label: '存证服务未启用' };
  return { tone: 'is-warn', label: '链节点暂不可达' };
}
