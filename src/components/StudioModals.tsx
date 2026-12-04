import React, { useState } from 'react';
import { Asset, ScreenId } from '../types';
import { AppIcon } from './AppIcon';

/* S11 Full Report Modal */
export const ReportModal: React.FC<{
  asset: Asset;
  onClose: () => void;
}> = ({ asset, onClose }) => (
  <div
    className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-lg"
    role="dialog"
    aria-modal="true"
    aria-label="完整检查报告"
  >
    <div className="w-full max-w-2xl bg-surface border border-border-subtle rounded-md overflow-hidden flex flex-col max-h-[85vh]">
      <div className="px-lg py-md border-b border-border-subtle flex items-center justify-between">
        <div className="flex items-center gap-sm">
          <span className="font-technical text-technical text-primary">报告 {asset.reportId}</span>
          <h2 className="font-heading text-heading text-text-primary">
            几何检查完整报告 · {asset.displayTitle}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="w-[32px] h-[32px] rounded-xs hover:bg-surface-hover text-text-muted hover:text-text-primary flex items-center justify-center"
        >
          <AppIcon name="close" size={18} />
        </button>
      </div>

      <div className="p-lg overflow-y-auto flex flex-col gap-md">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-sm">
          <div className="p-sm rounded-sm bg-background border border-border-subtle">
            <div className="font-caption text-caption text-text-muted">输入版本</div>
            <div className="font-technical text-technical text-text-primary">{asset.version}</div>
          </div>
          <div className="p-sm rounded-sm bg-background border border-border-subtle">
            <div className="font-caption text-caption text-text-muted">候选版本</div>
            <div className="font-technical text-technical text-primary">
              {asset.candidateVersion}
            </div>
          </div>
          <div className="p-sm rounded-sm bg-background border border-border-subtle">
            <div className="font-caption text-caption text-text-muted">开放边界变化</div>
            <div className="font-technical text-technical text-success tabular-nums">
              {asset.edgeCount} → 0
            </div>
          </div>
          <div className="p-sm rounded-sm bg-background border border-border-subtle">
            <div className="font-caption text-caption text-text-muted">非流形边</div>
            <div className="font-technical text-technical text-success tabular-nums">
              {asset.nonManifoldEdges}
            </div>
          </div>
        </div>

        <div className="p-md rounded-sm bg-background border border-border-subtle flex flex-col gap-xs">
          <span className="font-label text-label text-text-primary">独立几何检查明细</span>
          <div className="flex justify-between font-caption text-caption py-xs border-b border-border-subtle">
            <span className="text-text-secondary">局部封闭性（{asset.regionId}）</span>
            <span className="text-success">通过 · 已形成水密局部网格</span>
          </div>
          <div className="flex justify-between font-caption text-caption py-xs border-b border-border-subtle">
            <span className="text-text-secondary">保留区域最大 Hausdorff 偏移</span>
            <span className="font-technical text-text-primary tabular-nums">0.000 mm</span>
          </div>
          <div className="flex justify-between font-caption text-caption py-xs border-b border-border-subtle">
            <span className="text-text-secondary">自然开口 {asset.openingId} 与底座 F-01</span>
            <span className="text-success">未发生几何改动</span>
          </div>
          <div className="flex justify-between font-caption text-caption pt-xs">
            <span className="text-text-secondary">真实完整参照误差</span>
            <span className="text-text-muted">
              {asset.id === 'CONTROL-004' ? 'P95 约 4.45 mm（驳回）' : '无完整真值参照，需人工目视评审'}
            </span>
          </div>
        </div>

        <div className="p-md rounded-sm bg-surface-raised border border-border-subtle flex flex-col gap-xs">
          <span className="font-label text-label text-primary">方案依据 · {asset.planId}</span>
          <p className="font-caption text-caption text-text-secondary">{asset.planRationale}</p>
          <p className="font-caption text-caption text-warning">前提：{asset.planAssumption}</p>
        </div>
      </div>

      <div className="px-lg py-md border-t border-border-subtle flex justify-end">
        <button
          type="button"
          onClick={onClose}
          className="h-[36px] px-md bg-surface-raised hover:bg-surface-hover border border-border-subtle rounded-sm font-label text-label text-text-primary"
        >
          关闭报告
        </button>
      </div>
    </div>
  </div>
);

/* S12 Archive Confirm Modal */
export const ArchiveConfirmModal: React.FC<{
  asset: Asset;
  onClose: () => void;
  onConfirmArchive: () => void;
}> = ({ asset, onClose, onConfirmArchive }) => (
  <div
    className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-lg"
    role="dialog"
    aria-modal="true"
    aria-label="采用候选并归档确认"
  >
    <div className="w-full max-w-lg bg-surface border border-border-subtle rounded-md overflow-hidden flex flex-col">
      <div className="px-lg py-md border-b border-border-subtle flex items-center justify-between">
        <h2 className="font-heading text-heading text-text-primary">确认采用并归档</h2>
        <button
          type="button"
          onClick={onClose}
          className="w-[32px] h-[32px] rounded-xs hover:bg-surface-hover text-text-muted hover:text-text-primary flex items-center justify-center"
        >
          <AppIcon name="close" size={18} />
        </button>
      </div>

      <div className="p-lg flex flex-col gap-md">
        <p className="font-body text-body text-text-secondary">
          即将正式采用 <span className="text-primary font-technical">候选 A · {asset.candidateVersion}</span>{' '}
          作为 <span className="text-text-primary">{asset.displayTitle}</span> 的发布版本并写入归档中心。
        </p>

        <div className="p-md rounded-sm bg-background border border-border-subtle flex flex-col gap-xs text-caption font-caption">
          <div className="flex justify-between">
            <span className="text-text-muted">原始扫描输入</span>
            <span className="text-text-primary">保持只读留存，不被覆盖</span>
          </div>
          <div className="flex justify-between">
            <span className="text-text-muted">绑定评审意见</span>
            <span className="text-text-secondary truncate max-w-[240px]">
              {asset.reviewerComment || '同意采用候选版本'}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-text-muted">评审人</span>
            <span className="text-text-primary">张评审</span>
          </div>
        </div>
      </div>

      <div className="px-lg py-md border-t border-border-subtle flex items-center justify-end gap-sm">
        <button
          type="button"
          onClick={onClose}
          className="h-[36px] px-md bg-surface-raised hover:bg-surface-hover border border-border-subtle rounded-sm font-label text-label text-text-primary"
        >
          取消
        </button>
        <button
          type="button"
          onClick={onConfirmArchive}
          className="h-[36px] px-md bg-primary hover:bg-primary-hover text-on-primary rounded-sm font-label text-label"
        >
          确认采用并归档
        </button>
      </div>
    </div>
  </div>
);

/* Command Palette Modal (⌘K) */
export const CommandPaletteModal: React.FC<{
  assets: Asset[];
  onClose: () => void;
  onNavigate: (screen: ScreenId) => void;
  onSelectAssetAndNavigate: (assetId: string, screen: ScreenId) => void;
}> = ({ assets, onClose, onNavigate, onSelectAssetAndNavigate }) => {
  const [query, setQuery] = useState('');

  const quickActions: { label: string; hint: string; action: () => void }[] = [
    { label: '返回资产库 (S04)', hint: '管理全部模型资产', action: () => onNavigate('s04') },
    { label: '导入新模型 (S05-1)', hint: '启动 4 步导入向导', action: () => onNavigate('s05-1') },
    { label: '打开工作概览 (S01)', hint: '全局任务与统计', action: () => onNavigate('s01') },
    { label: '打开归档中心 (S13)', hint: '查看已采用归档记录', action: () => onNavigate('s13') },
    ...assets.map((a) => ({
      label: `打开 ${a.displayTitle}`,
      hint: `${a.statusLabel} · ${a.actionLabel}`,
      action: () => onSelectAssetAndNavigate(a.id, a.targetScreen),
    })),
  ].filter(
    (item) =>
      !query.trim() ||
      item.label.toLowerCase().includes(query.toLowerCase()) ||
      item.hint.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-start justify-center pt-[14vh] p-lg"
      role="dialog"
      aria-modal="true"
      aria-label="命令面板"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-surface border border-border-control rounded-md overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-md border-b border-border-subtle flex items-center gap-sm">
          <AppIcon name="search" size={18} className="text-text-muted" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="跳转界面、切换资产或执行操作..."
            className="flex-1 bg-transparent text-text-primary placeholder:text-text-muted font-body text-body focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="font-technical text-technical text-text-muted px-xs py-0.5 rounded-xs border border-border-subtle"
          >
            ESC
          </button>
        </div>
        <div className="max-h-[320px] overflow-y-auto divide-y divide-border-subtle">
          {quickActions.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => {
                item.action();
                onClose();
              }}
              className="w-full px-md py-sm flex items-center justify-between text-left hover:bg-surface-hover transition-colors duration-state-change"
            >
              <span className="font-label text-label text-text-primary">{item.label}</span>
              <span className="font-caption text-caption text-text-muted">{item.hint}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

/* Help Modal */
export const HelpModal: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <div
    className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-lg"
    role="dialog"
    aria-modal="true"
    aria-label="相机与操作帮助"
  >
    <div className="w-full max-w-md bg-surface border border-border-subtle rounded-md overflow-hidden flex flex-col">
      <div className="px-lg py-md border-b border-border-subtle flex items-center justify-between">
        <h2 className="font-heading text-heading text-text-primary">三维视口操作指南</h2>
        <button
          type="button"
          onClick={onClose}
          className="w-[32px] h-[32px] rounded-xs hover:bg-surface-hover text-text-muted hover:text-text-primary flex items-center justify-center"
        >
          <AppIcon name="close" size={18} />
        </button>
      </div>
      <div className="p-lg flex flex-col gap-sm text-caption font-caption">
        <div className="flex justify-between py-xs border-b border-border-subtle">
          <span className="text-text-secondary">左键拖拽画布</span>
          <span className="font-technical text-text-primary">平移模型视角</span>
        </div>
        <div className="flex justify-between py-xs border-b border-border-subtle">
          <span className="text-text-secondary">鼠标滚轮</span>
          <span className="font-technical text-text-primary">缩放视口比例</span>
        </div>
        <div className="flex justify-between py-xs border-b border-border-subtle">
          <span className="text-text-secondary">工具栏「线框 / 测量」</span>
          <span className="font-technical text-text-primary">叠加网格线与尺寸标尺</span>
        </div>
        <div className="flex justify-between py-xs">
          <span className="text-text-secondary">快捷键 ⌘K / Ctrl+K</span>
          <span className="font-technical text-text-primary">打开全局命令面板</span>
        </div>
      </div>
      <div className="px-lg py-md border-t border-border-subtle flex justify-end">
        <button
          type="button"
          onClick={onClose}
          className="h-[36px] px-md bg-primary hover:bg-primary-hover text-on-primary rounded-sm font-label text-label"
        >
          知道了
        </button>
      </div>
    </div>
  </div>
);
