export type EvidenceStatus = 'NOT_REQUESTED' | 'PENDING' | 'PROCESSING' | 'CONFIRMED' | 'FAILED';

export function evidencePresentation(status: string | null | undefined) {
  switch (status) {
    case 'CONFIRMED': return { label: '已存证', tone: 'success', pending: false } as const;
    case 'PENDING': return { label: '待存证', tone: 'warning', pending: true } as const;
    case 'PROCESSING': return { label: '存证中', tone: 'warning', pending: true } as const;
    case 'FAILED': return { label: '存证失败', tone: 'error', pending: false } as const;
    case 'NOT_REQUESTED': return { label: '未申请存证', tone: 'neutral', pending: false } as const;
    default: return { label: '存证状态待确认', tone: 'neutral', pending: false } as const;
  }
}

export function evidenceVerificationLabel(kind: 'chain' | 'files', status: string) {
  if (kind === 'chain') {
    switch (status) {
      case 'MATCH': return '链上摘要一致';
      case 'NOT_FOUND': return '链上尚无对应存证';
      case 'MISMATCH': return '链上记录与归档材料不一致';
      default: return '暂时无法核验链上记录';
    }
  }
  switch (status) {
    case 'MATCH': return '关联文件完整性一致';
    case 'MISMATCH': return '关联文件完整性不一致';
    case 'FORBIDDEN': return '当前权限不允许核验部分关联文件';
    default: return '暂时无法核验关联文件';
  }
}
