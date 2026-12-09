import React, { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Asset, ScreenId } from '../types';
import { AppIcon } from './AppIcon';
import { useModalFocus } from './useModalFocus';
import { menuItemIndex } from './menuKeyboard';

/* S11 Full Report Modal */
export const ReportModal: React.FC<{
  asset: Asset;
  onClose: () => void;
}> = ({ asset, onClose }) => {
  const prefersReducedMotion = useReducedMotion();
  const focusRef = useModalFocus(onClose);

  return (
    <div
      ref={focusRef} tabIndex={-1}
      className="fixed inset-0 z-50 bg-black/68 backdrop-blur-[3px] flex items-center justify-center p-lg"
      role="dialog"
      aria-modal="true"
      aria-label="完整检查报告"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 6 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: prefersReducedMotion ? 0.01 : 0.18, ease: [0.2, 0, 0, 1] }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[680px] bg-[#1E2225] border border-[#363D43] rounded-[14px] shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_24px_64px_rgba(0,0,0,0.62)] overflow-hidden flex flex-col max-h-[85vh]"
      >
        <div className="px-xl py-md border-b border-[#2D3338] flex items-center justify-between gap-md">
          <div className="flex items-center gap-sm min-w-0">
            <span className="px-2 py-[2px] rounded-full bg-[#342B20] border border-[#EDB263]/35 font-technical text-[11px] text-[#EDB263] shrink-0">
              报告 {asset.reportId}
            </span>
            <h2 className="font-heading text-[16px] font-semibold text-[#F0EEE9] truncate">
              示例检查说明 · {asset.displayTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭报告"
            className="w-[32px] h-[32px] rounded-[6px] hover:bg-[#2C3135] text-[#929CA5] hover:text-[#F0EEE9] flex items-center justify-center shrink-0 transition-colors"
          >
            <AppIcon name="close" size={17} />
          </button>
        </div>

        <div className="p-xl overflow-y-auto flex flex-col gap-md">
          <p className="text-caption text-warning">本页为交互样例，造型和数值未由当前网格实算。不是上传文件的检查结论，实际修复与检查服务尚未接入。</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-sm">
            <div className="p-sm rounded-[8px] bg-[#16191B] border border-[#2B3136]">
              <div className="font-caption text-[11.5px] text-[#929CA5]">输入版本</div>
              <div className="font-technical text-[13px] text-[#F0EEE9] mt-0.5">{asset.version}</div>
            </div>
            <div className="p-sm rounded-[8px] bg-[#16191B] border border-[#2B3136]">
              <div className="font-caption text-[11.5px] text-[#929CA5]">候选版本</div>
              <div className="font-technical text-[13px] text-[#EDB263] mt-0.5">
                {asset.candidateVersion}
              </div>
            </div>
            <div className="p-sm rounded-[8px] bg-[#16191B] border border-[#2B3136]">
              <div className="font-caption text-[11.5px] text-[#929CA5]">开放边界变化</div>
              <div className="font-technical text-[13px] text-[#85D4AE] tabular-nums mt-0.5">
                {asset.edgeCount} → 0
              </div>
            </div>
            <div className="p-sm rounded-[8px] bg-[#16191B] border border-[#2B3136]">
              <div className="font-caption text-[11.5px] text-[#929CA5]">非流形边</div>
              <div className="font-technical text-[13px] text-[#85D4AE] tabular-nums mt-0.5">
                {asset.nonManifoldEdges}
              </div>
            </div>
          </div>

          <div className="p-md rounded-[10px] bg-[#16191B] border border-[#2B3136] flex flex-col gap-1">
            <span className="font-label text-[13px] text-[#F0EEE9] mb-1">独立几何检查明细</span>
            <div className="flex justify-between font-caption text-[12.5px] py-2 border-b border-[#252A2E]">
              <span className="text-[#BBC0C5]">局部封闭性（{asset.regionId}）</span>
              <span className="text-[#F3C677]">示例值 · 未实算</span>
            </div>
            <div className="flex justify-between font-caption text-[12.5px] py-2 border-b border-[#252A2E]">
              <span className="text-[#BBC0C5]">保留区域原始顶点位移</span>
              <span className="font-technical text-[#F0EEE9] tabular-nums">未执行当前网格检查</span>
            </div>
            <div className="flex justify-between font-caption text-[12.5px] py-2 border-b border-[#252A2E]">
              <span className="text-[#BBC0C5]">自然开口 {asset.openingId} 与底座 F-01</span>
              <span className="text-[#F3C677]">设计约束 · 待检查</span>
            </div>
            <div className="flex justify-between font-caption text-[12.5px] pt-2">
              <span className="text-[#BBC0C5]">真实完整参照误差</span>
              <span className="text-[#F3C677]">
                {asset.id === 'CONTROL-004' ? 'P95 约 4.45 mm（超限驳回）' : '无法计算：无完整参照'}
              </span>
            </div>
          </div>

          <div className="p-md rounded-[10px] bg-[#24282B] border border-[#33393E] flex flex-col gap-1.5">
            <span className="font-label text-[12.5px] text-[#EDB263]">方案依据 · {asset.planId}</span>
            <p className="font-caption text-[12.5px] text-[#BBC0C5] leading-relaxed">
              {asset.planRationale}
            </p>
            <p className="font-caption text-[12px] text-[#F3C677] leading-relaxed">
              前提：{asset.planAssumption}
            </p>
          </div>
        </div>

        <div className="px-xl py-md border-t border-[#2D3338] bg-[#191C1F] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="h-[36px] px-lg bg-[#24282B] hover:bg-[#2C3135] border border-[#363D43] rounded-[6px] font-label text-[13px] text-[#F0EEE9] transition-colors"
          >
            关闭报告
          </button>
        </div>
      </motion.div>
    </div>
  );
};

/* S12 Archive Confirm Modal */
export const ArchiveConfirmModal: React.FC<{
  asset: Asset;
  onClose: () => void;
  onConfirmArchive: () => void;
}> = ({ asset, onClose, onConfirmArchive }) => {
  const prefersReducedMotion = useReducedMotion();
  const focusRef = useModalFocus(onClose);

  return (
    <div
      ref={focusRef} tabIndex={-1}
      className="fixed inset-0 z-50 bg-black/68 backdrop-blur-[3px] flex items-center justify-center p-lg"
      role="dialog"
      aria-modal="true"
      aria-label="采用候选并归档确认"
      onClick={onClose}
    >
      <motion.div
        data-testid="archive-confirm-dialog"
        initial={{ opacity: 0, scale: 0.97, y: 6 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: prefersReducedMotion ? 0.01 : 0.18, ease: [0.2, 0, 0, 1] }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[520px] bg-[#1E2225] border border-[#363D43] rounded-[14px] shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_24px_64px_rgba(0,0,0,0.62)] overflow-hidden flex flex-col"
      >
        <div className="px-xl py-md border-b border-[#2D3338] flex items-center justify-between gap-md">
          <div className="flex items-center gap-2">
            <span className="w-[7px] h-[7px] rounded-full bg-[#EDB263]" />
            <h2 className="font-heading text-[16px] font-semibold text-[#F0EEE9]">
              确认采用并归档
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭确认弹窗"
            className="w-[32px] h-[32px] rounded-[6px] hover:bg-[#2C3135] text-[#929CA5] hover:text-[#F0EEE9] flex items-center justify-center transition-colors"
          >
            <AppIcon name="close" size={17} />
          </button>
        </div>

        <div className="p-xl flex flex-col gap-md">
          <p className="font-body text-[13.5px] text-[#BBC0C5] leading-relaxed">
            即将正式采用{' '}
            <span className="text-[#EDB263] font-technical">
              候选 A · {asset.candidateVersion}
            </span>{' '}
            作为 <span className="text-[#F0EEE9] font-medium">{asset.displayTitle}</span>{' '}
            的示例采用版本，并记录本标签页的会话决定。本原型尚未提供服务器持久归档或模型文件包。
          </p>

          <div className="p-md rounded-[10px] bg-[#16191B] border border-[#2B3136] flex flex-col gap-2 text-[12.5px] font-caption">
            <div className="flex items-center justify-between gap-md">
              <span className="text-[#929CA5]">原始扫描输入</span>
              <span className="text-[#F0EEE9]">输入 {asset.version} · 只读留存不被覆盖</span>
            </div>
            <div className="flex items-center justify-between gap-md">
              <span className="text-[#929CA5]">绑定方案与检查</span>
              <span className="font-technical text-[#BBC0C5]">
                方案 {asset.planId} · 报告 {asset.reportId}
              </span>
            </div>
            <div className="flex items-center justify-between gap-md">
              <span className="text-[#929CA5]">评审人</span>
              <span className="text-[#F0EEE9]">张评审</span>
            </div>
            <div className="flex items-start justify-between gap-md pt-1.5 border-t border-[#252A2E]">
              <span className="text-[#929CA5] shrink-0">采用意见</span>
              <span className="text-[#BBC0C5] text-right leading-relaxed">
                {asset.reviewerComment || '同意采用候选版本并留存原始快照。'}
              </span>
            </div>
          </div>
        </div>

        <div className="px-xl py-md border-t border-[#2D3338] bg-[#191C1F] flex items-center justify-end gap-sm">
          <button
            type="button"
            onClick={onClose}
            className="h-[38px] px-md bg-[#24282B] hover:bg-[#2C3135] border border-[#363D43] rounded-[6px] font-label text-[13px] text-[#F0EEE9] transition-colors"
          >
            取消
          </button>
          <button
            type="button"
            onClick={onConfirmArchive}
            className="h-[38px] px-lg btn-primary-craft rounded-[6px] font-label text-[13px] font-medium"
          >
            确认采用并归档
          </button>
        </div>
      </motion.div>
    </div>
  );
};

/* Command Palette Modal (⌘K) */
export const CommandPaletteModal: React.FC<{
  assets: Asset[];
  onClose: () => void;
  onNavigate: (screen: ScreenId) => void;
  onSelectAssetAndNavigate: (assetId: string, screen: ScreenId) => void;
  actions?: { label: string; hint: string; action: () => void }[];
  onSearch?: (query: string) => void;
  searchStatus?: string;
}> = ({ assets, onClose, onNavigate, onSelectAssetAndNavigate, actions, onSearch, searchStatus }) => {
  const [query, setQuery] = useState('');
  const prefersReducedMotion = useReducedMotion();
  const focusRef = useModalFocus(onClose, 'input');

  const quickActions: { label: string; hint: string; action: () => void }[] = (actions ?? [
    { label: '返回工作空间', hint: '三维修复主工作台', action: () => onNavigate('s08') },
    { label: '打开资产库', hint: '浏览与筛选全部模型资产', action: () => onNavigate('s04') },
    { label: '导入新模型', hint: '启动 4 步模型导入向导', action: () => onNavigate('s05-1') },
    { label: '打开工作概览', hint: '继续工作与待办列表', action: () => onNavigate('s01') },
    { label: '打开修复任务 (S14)', hint: '查看本地几何执行队列', action: () => onNavigate('s14') },
    { label: '打开归档中心 (S13)', hint: '查看已采用不可变归档记录', action: () => onNavigate('s13') },
    ...assets.map((a) => ({
      label: `打开 ${a.displayTitle}`,
      hint: `${a.sourceType} · ${a.statusLabel}`,
      action: () => onSelectAssetAndNavigate(a.id, a.targetScreen),
    })),
  ]).filter(
    (item) =>
      !query.trim() ||
      item.label.toLowerCase().includes(query.toLowerCase()) ||
      item.hint.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <div
      ref={focusRef} tabIndex={-1}
      className="fixed inset-0 z-50 bg-black/68 backdrop-blur-[3px] flex items-start justify-center pt-[14vh] p-lg"
      role="dialog"
      aria-modal="true"
      aria-label="命令面板"
      onKeyDown={event => {
        const items=Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-command-action]'));
        const input=(event.target as HTMLElement).tagName==='INPUT';
        if(input&&event.key==='Enter'&&quickActions[0]){event.preventDefault();quickActions[0].action();onClose();return;}
        if(input&&(event.key==='Home'||event.key==='End'))return;
        const next=menuItemIndex(event.key,items.indexOf(document.activeElement as HTMLButtonElement),items.length);
        if(next!==null){event.preventDefault();items[next]?.focus();}
      }}
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.98, y: -6 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: prefersReducedMotion ? 0.01 : 0.16, ease: [0.2, 0, 0, 1] }}
        className="w-full max-w-[540px] bg-[#1E2225] border border-[#3E464E] rounded-[14px] shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_24px_64px_rgba(0,0,0,0.65)] overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="kin-search-surface mx-sm mt-sm px-md py-sm flex items-center gap-sm">
          <AppIcon name="search" size={17} className="text-[#929CA5]" />
          <input
            type="text"
            aria-label="搜索项目、模型或操作"
            value={query}
            onChange={(e) => { setQuery(e.target.value); onSearch?.(e.target.value); }}
            placeholder="搜索项目、模型资产、页面或动作..."
            className="flex-1 bg-transparent text-[#F0EEE9] placeholder:text-[#929CA5] font-body text-[14px] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭命令面板"
            className="font-technical text-[11px] text-[#929CA5] px-2 py-0.5 rounded-[4px] bg-[#141617] border border-[#33393E] hover:text-[#F0EEE9]"
          >
            ESC
          </button>
        </div>
        <div className="max-h-[340px] overflow-y-auto divide-y divide-[#262B30]">
          {searchStatus && <p role="status" className="px-lg py-sm text-caption text-text-muted">{searchStatus}</p>}
          {quickActions.length === 0 ? (
            <div className="px-lg py-xl text-center font-caption text-[13px] text-[#929CA5]">
              未找到匹配「{query}」的页面或资产
            </div>
          ) : (
            quickActions.map((item) => (
              <button
                key={item.label}
                type="button"
                data-command-action
                onClick={() => {
                  item.action();
                  onClose();
                }}
                className="w-full px-lg py-sm flex items-center justify-between gap-md text-left hover:bg-[#272C31] transition-colors duration-150"
              >
                <span className="font-label text-[13px] text-[#F0EEE9]">{item.label}</span>
                <span className="font-caption text-[12px] text-[#929CA5] shrink-0">{item.hint}</span>
              </button>
            ))
          )}
        </div>
      </motion.div>
    </div>
  );
};

/* Help Modal */
export const HelpModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const prefersReducedMotion = useReducedMotion();
  const focusRef = useModalFocus(onClose);

  return (
    <div
      ref={focusRef} tabIndex={-1}
      className="fixed inset-0 z-50 bg-black/68 backdrop-blur-[3px] flex items-center justify-center p-lg"
      role="dialog"
      aria-modal="true"
      aria-label="相机与操作帮助"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 6 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: prefersReducedMotion ? 0.01 : 0.18, ease: [0.2, 0, 0, 1] }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[460px] bg-[#1E2225] border border-[#363D43] rounded-[14px] shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_24px_64px_rgba(0,0,0,0.62)] overflow-hidden flex flex-col"
      >
        <div className="px-xl py-md border-b border-[#2D3338] flex items-center justify-between">
          <h2 className="font-heading text-[16px] font-semibold text-[#F0EEE9]">
            三维视口操作指南
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭帮助"
            className="w-[32px] h-[32px] rounded-[6px] hover:bg-[#2C3135] text-[#929CA5] hover:text-[#F0EEE9] flex items-center justify-center transition-colors"
          >
            <AppIcon name="close" size={17} />
          </button>
        </div>
        <div className="p-xl flex flex-col gap-xs text-[13px] font-caption">
          <div className="flex justify-between py-2 border-b border-[#262B30]">
            <span className="text-[#BBC0C5]">左键拖拽画布</span>
            <span className="font-technical text-[#F0EEE9]">环绕旋转观察模型</span>
          </div>
          <div className="flex justify-between py-2 border-b border-[#262B30]">
            <span className="text-[#BBC0C5]">右键拖拽画布</span>
            <span className="font-technical text-[#F0EEE9]">平移视口中心</span>
          </div>
          <div className="flex justify-between py-2 border-b border-[#262B30]">
            <span className="text-[#BBC0C5]">点击模型缺损区</span>
            <span className="font-technical text-[#F0EEE9]">高亮选区并展开 Agent 面板</span>
          </div>
          <div className="flex justify-between py-2 border-b border-[#262B30]">
            <span className="text-[#BBC0C5]">鼠标滚轮</span>
            <span className="font-technical text-[#F0EEE9]">缩放视口比例</span>
          </div>
          <div className="flex justify-between py-2 border-b border-[#262B30]">
            <span className="text-[#BBC0C5]">底部 Dock「线框 / 测量」</span>
            <span className="font-technical text-[#F0EEE9]">叠加网格线与尺寸标尺</span>
          </div>
          <div className="flex justify-between pt-2">
            <span className="text-[#BBC0C5]">快捷键 ⌘K / Ctrl+K</span>
            <span className="font-technical text-[#F0EEE9]">打开全局命令面板</span>
          </div>
        </div>
        <div className="px-xl py-md border-t border-[#2D3338] bg-[#191C1F] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="h-[36px] px-lg btn-primary-craft rounded-[6px] font-label text-[13px] font-medium"
          >
            知道了
          </button>
        </div>
      </motion.div>
    </div>
  );
};
