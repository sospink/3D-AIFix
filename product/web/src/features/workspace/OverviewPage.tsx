import { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowUpRight, Bot, Check, CheckCircle2, ChevronRight, CircleAlert, Clock3, FileCheck2, Layers3, Link2, RefreshCw, Upload } from 'lucide-react';
import { SlidingTabs } from '../../components/SlidingTabs';
import { OverviewSkeleton } from '../../components/Skeleton';
import { AssetPreview } from '../assets/AssetPreview';
import { overviewAction, overviewDate, overviewStageLabels } from '../../domain/workspaceOverview';
import { overviewAgentSteps } from '../../domain/overviewProgress';
import type { AssetRecord } from '../production/types';
import type { OverviewActivity, OverviewAsset, OverviewBinding, OverviewStage } from './overviewTypes';
import { OverviewTrendChart } from './OverviewTrendChart';
import { OverviewModelStage } from './OverviewModelStage';
import './OverviewPage.css';

const activityLabel: Record<OverviewActivity['kind'], string> = {
  IMPORTED: '导入模型', REPAIRED: '修复执行完成', ADOPTED: '人工采用', ARCHIVED: '归档完成', EVIDENCE: '链上存证',
};

export function OverviewPage({ binding, feedback }: { binding?: OverviewBinding; feedback?: React.ReactNode }) {
  const [chartMode, setChartMode] = useState<'trend' | 'stages'>('trend');
  const [stageFilter, setStageFilter] = useState<OverviewStage | 'ALL'>('ALL');
  const reducedMotion = useReducedMotion();
  if (!binding) return <section className="ov-page"><h1>工作概览</h1>{feedback || <p className="ov-empty">正在加载当前项目概览…</p>}</section>;
  const b = binding, data = b.data, review = b.mode === 'REVIEW';
  const allAssets = data?.assets ?? [];
  const selected = allAssets.find(asset => asset.id === b.selectedId) ?? null;
  const openAsset = (asset: OverviewAsset) => b.onAsset(asset.id, asset.stage === 'REVIEW' ? 's10' : undefined);
  const openComparison = () => { if (selected) b.onAsset(selected.id, selected.candidateVersionId ? 's10' : undefined); };
  const visible = stageFilter === 'ALL' ? allAssets : allAssets.filter(asset => asset.stage === stageFilter);
  const pending = allAssets.filter(asset => asset.stage === 'REVIEW' || asset.stage === 'CONFIRMATION');
  const sidebarAssets = (pending.length ? pending : allAssets).slice(0, 2);
  const totalStages = data?.stages.reduce((sum, stage) => sum + stage.count, 0) ?? 0;
  const selectFilter = (value: OverviewStage | 'ALL') => setStageFilter(value);
  const stats = data ? [
    { label: '模型资产', value: data.metrics.assetTotal, stage: 'ALL' as const },
    ...(!review ? [{ label: `${b.days}日处理`, value: data.metrics.processedTaskTotal, stage: 'ALL' as const }] : []),
    { label: review ? '待确认方案' : '待确认', value: data.metrics.pendingPlanTotal, stage: 'CONFIRMATION' as const },
    { label: review ? '待评审候选' : '待评审', value: data.metrics.pendingReviewTotal, stage: 'REVIEW' as const },
    { label: '已归档', value: data.metrics.archivedAssetTotal, stage: 'ARCHIVED' as const },
  ] : [];
  return <section className={`ov-page ${review ? 'is-review' : 'is-operations'}`} aria-label={review ? '评审工作概览' : '资产数据工作概览'}>
    <header className="ov-header">
      <div className="ov-heading"><div className="ov-title-line"><h1>工作概览</h1>{!review && <span>ASSET OBSERVATORY</span>}{b.readOnly && <span className="ov-readonly">只读</span>}</div>
        {review && <p>AI 辅助的 3D 扫描修复与资产溯源平台<span aria-hidden="true"> · </span>{b.projectName}</p>}</div>
      <div className="ov-heading-actions">
        {!review && <SlidingTabs value={String(b.days)} onChange={value => b.onDaysChange(value === '30' ? 30 : 7)} ariaLabel="概览统计周期"
          fullWidth={false} size="sm" showAmberDot={false} items={[{ id: '7', label: '近7天' }, { id: '30', label: '近30天' }]} />}
        <button type="button" className="ov-icon-button" aria-label="刷新工作概览" title="刷新工作概览" disabled={b.loading} onClick={b.onRefresh}><RefreshCw size={16} className={b.loading ? 'live-spin' : ''} /></button>
        {b.canImport && <button type="button" className="ov-primary" onClick={b.onImport}><Upload size={16} />导入模型</button>}
      </div>
    </header>
    {b.error && <div className="ov-error" role="alert"><span>{b.error}</span><button type="button" onClick={b.onRefresh}>重新加载</button></div>}
    {!data ? (b.loading ? <OverviewSkeleton label="正在读取项目数据…" /> : <div className="ov-loading" role="status"><span>概览数据暂不可用</span></div>) : <>
      <div className="ov-metrics" aria-label="当前项目统计">
        {stats.map(stat => <button key={stat.label} type="button" aria-pressed={stageFilter === stat.stage} onClick={() => selectFilter(stat.stage)}>
          <motion.strong key={`${stat.label}-${stat.value}`} initial={reducedMotion ? false : { opacity: .4, y: 3 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .22 }}>{stat.value.toLocaleString()}</motion.strong><span>{stat.label}</span>
        </button>)}
      </div>
      {review ? <>
        <div className="ov-review-grid">
          <div className="ov-panel ov-review-model">
            <OverviewModelStage key={`${b.selectedId}|${data.role}`} asset={b.focus} loading={b.focusLoading} error={b.focusError} onRetry={b.onRetryFocus} onOpen={openComparison} />
            <div className="ov-model-rail" aria-label="切换评审资产">
              {allAssets.slice(0, 5).map(asset => <button key={asset.id} type="button" aria-pressed={asset.id === b.selectedId} onClick={() => b.onSelect(asset.id)}>
                <AssetThumb asset={asset} b={b} /><span><strong>{asset.name}</strong><small>{overviewStageLabels[asset.stage]}</small></span>
              </button>)}
              {!allAssets.length && <p className="ov-empty">导入并分析模型后，在此查看真实三维资产。</p>}
            </div>
          </div>
          <aside className="ov-panel ov-review-todos">
            <div className="ov-section-heading"><h2>今日待办 <span>({data.metrics.pendingReviewTotal + data.metrics.pendingPlanTotal})</span></h2><button type="button" className="ov-text-action" onClick={() => b.onPage('assets')}>全部资产<ChevronRight size={14} /></button></div>
            <div className="ov-todo-list">
              {!pending.length && !!allAssets.length && <p className="ov-todo-context">暂无待办 · 最近处理的资产</p>}
              {sidebarAssets.map(asset => <div className={`ov-todo ${asset.id === b.selectedId ? 'is-selected' : ''}`} key={asset.id}>
                <button className="ov-todo-select" type="button" onClick={() => b.onSelect(asset.id)}><AssetThumb asset={asset} b={b} /><span><strong title={asset.name}>{asset.name}</strong><small>{overviewStageLabels[asset.stage]}</small></span></button>
                <button type="button" className={asset.id === b.selectedId && asset.stage === 'CONFIRMATION' ? 'ov-primary' : 'ov-secondary'} onClick={() => openAsset(asset)}>{overviewAction(asset, b.readOnly)}<ChevronRight size={13} /></button>
              </div>)}
              {!allAssets.length && <div className="ov-todo-empty"><FileCheck2 size={24} /><strong>当前没有待评审事项</strong><span>新的候选就绪后会出现在这里。</span></div>}
            </div>
            <div className="ov-agent-heading"><Bot size={17} /><h3>修复 Agent 流程</h3><button type="button" className="ov-text-action" onClick={() => b.onPage('tasks')}>任务记录<ArrowUpRight size={13} /></button></div>
            <AgentProgress asset={selected} record={b.focus} />
          </aside>
        </div>
        <section className="ov-panel ov-review-bottom">
          <ActivityList b={b} compact />
          <div className="ov-review-trend"><div className="ov-section-heading"><h2>{b.days} 日资产流转</h2><span className="ov-trend-total"><strong>{data.trend.reduce((sum, point) => sum + point.imported + point.archived, 0)}</strong>流转记录</span></div>
            <OverviewTrendChart trend={data.trend} stages={data.stages} compact />
          </div>
        </section>
      </> : <>
        <div className="ov-operations-grid">
          <section className="ov-panel ov-trend-panel">
            <div className="ov-section-heading"><h2>{chartMode === 'trend' ? '资产处理趋势' : '资产阶段分布'}</h2>
              <SlidingTabs value={chartMode} onChange={setChartMode} ariaLabel="切换概览图表" size="sm" fullWidth={false} showAmberDot={false}
                items={[{ id: 'trend', label: '数量' }, { id: 'stages', label: '阶段' }]} />
            </div>
            <OverviewTrendChart trend={data.trend} stages={data.stages} mode={chartMode} />
            <div className="ov-stage-summary">
              <div className="ov-section-heading"><h3>当前阶段分布</h3><span>{data.metrics.assetTotal} 个资产</span></div>
              {totalStages > 0 ? <div className="ov-stage-bar">{data.stages.filter(stage => stage.count > 0).map(stage =>
                <button key={stage.key} type="button" title={`${stage.label} ${stage.count}`} aria-label={`筛选当前列表：${stage.label} ${stage.count}个资产`} aria-pressed={stageFilter === stage.key}
                  className={`stage-${stage.key.toLowerCase()}`} style={{ flexGrow: stage.count }} onClick={() => selectFilter(stage.key)} />)}</div> : <p className="ov-empty-inline">尚无资产，导入后将显示阶段分布。</p>}
              <div className="ov-stage-labels">{data.stages.filter(stage => stage.count > 0).map(stage =>
                <button key={stage.key} type="button" aria-pressed={stageFilter === stage.key} onClick={() => selectFilter(stage.key)}>{stage.label}<strong>{stage.count}</strong></button>)}</div>
            </div>
          </section>
          <aside className="ov-panel ov-focus-panel">
            <div className="ov-section-heading"><h2>当前关注</h2>{selected && <StageBadge stage={selected.stage} />}</div>
            <OverviewModelStage key={`${b.selectedId}|${data.role}`} asset={b.focus} loading={b.focusLoading} error={b.focusError} onRetry={b.onRetryFocus} compact onOpen={openComparison} />
          </aside>
        </div>
        <section className="ov-assets-section">
          <div className="ov-section-heading"><h2>优先处理 <span>{visible.length}</span></h2><div className="ov-list-actions">
            {stageFilter !== 'ALL' && <button className="ov-text-action" type="button" onClick={() => selectFilter('ALL')}>清除筛选</button>}
            <button type="button" className="ov-text-action" onClick={() => b.onPage('assets')}>查看全部资产<ArrowUpRight size={14} /></button>
          </div></div>
          <div className="ov-assets-list">
            {visible.slice(0, 3).map(asset => <div key={asset.id} className={`ov-asset-row ${asset.id === b.selectedId ? 'is-selected' : ''}`}>
              <button type="button" className="ov-asset-select" aria-pressed={asset.id === b.selectedId} onClick={() => b.onSelect(asset.id)}>
                <AssetThumb asset={asset} b={b} /><strong title={asset.name}>{asset.name}</strong>
              </button><StageBadge stage={asset.stage} /><time dateTime={asset.updatedAt}>{overviewDate(asset.updatedAt, true)}</time>
              <button className="ov-secondary" type="button" onClick={() => openAsset(asset)}>{overviewAction(asset, b.readOnly)}<ChevronRight size={14} /></button>
            </div>)}
            {visible.length > 0 && visible.length < 3 && <div className="ov-list-filler">
              <span>{stageFilter !== 'ALL' ? `当前筛选阶段共有 ${visible.length} 条记录` : `当前项目共有 ${allAssets.length} 条资产记录（最多展示 3 条优先项）`}</span>
              {stageFilter !== 'ALL' ? <button type="button" onClick={() => selectFilter('ALL')}>查看全部阶段</button> :
                b.canImport ? <button type="button" onClick={b.onImport}>继续导入模型</button> : null}
            </div>}
            {!visible.length && <div className="ov-list-empty"><Layers3 size={23} /><strong>{allAssets.length ? '当前列表没有该阶段的资产' : '从第一个模型开始'}</strong>
              <span>{allAssets.length ? '阶段总数统计整个项目，可前往资产库查看全部。' : '导入残缺模型后，这里会显示实际分析、修复和归档进度。'}</span>
              {b.canImport && !allAssets.length && <button type="button" className="ov-primary" onClick={b.onImport}><Upload size={15} />导入模型</button>}</div>}
          </div>
        </section>
      </>}
      <footer className="ov-footer"><div className="ov-service-status" aria-label="实际服务连接状态">
        <ServiceStatus ready={b.platform ? b.platform.api === 'UP' && b.platform.storage === 'UP' : null} name="文件导入接入" onClick={() => b.onPage('sources')} />
        <span className="ov-footer-divider" />
        <ServiceStatus ready={b.platform ? b.platform.worker === 'UP' : null} name="CPU Worker 可用" onClick={() => b.onPage('resources')} />
        <span className="ov-footer-divider" />
        <ServiceStatus ready={b.platform ? b.platform.harness === 'UP' : null} name="Harness 可用" onClick={() => b.onPage('resources')} />
      </div>
        <div className="ov-footer-meta"><span>最近更新于 {overviewDate(data.generatedAt)}</span><span className="ov-footer-divider" /><button type="button" onClick={() => b.onPage('archives')}><Link2 size={14} />{data.metrics.evidenceConfirmedTotal} 条已存证<ChevronRight size={13} /></button></div>
      </footer>
    </>}
  </section>;
}

function ServiceStatus({ ready, name, onClick }: { ready: boolean | null; name: string; onClick: () => void }) {
  return <button type="button" onClick={onClick} title={ready === null ? '连接状态尚未确认，点击查看' : ready ? '服务已连接，点击查看' : '服务未就绪，点击查看'}>
    {ready ? <CheckCircle2 size={17} className="is-ready" /> : <CircleAlert size={16} />}
    <span>{ready === null ? name.replace('可用', '待确认') : ready ? name : name.replace('可用', '未就绪')}</span>
  </button>;
}
function StageBadge({ stage }: { stage: OverviewStage }) {
  return <span className={`ov-stage-badge stage-${stage.toLowerCase()}`}>{overviewStageLabels[stage]}</span>;
}
function AssetThumb({ asset, b }: { asset: OverviewAsset; b: OverviewBinding }) {
  const record = b.thumbnails.get(asset.id) ?? (b.focus?.id === asset.id ? b.focus : null);
  return <span className="ov-asset-thumb">{record ? <AssetPreview asset={record} compact /> : <Layers3 size={20} aria-hidden="true" />}</span>;
}
function AgentProgress({ asset, record }: { asset: OverviewAsset | null; record: AssetRecord | null }) {
  if (!asset) return <p className="ov-empty-inline">选择一个资产，查看它的处理阶段。</p>;
  const steps = overviewAgentSteps(asset, record);
  return <ol className="ov-agent-steps">{steps.map(step => <li key={step.id} className={`is-${step.state.toLowerCase()}`}>
    <span className="ov-step-dot">{step.state === 'COMPLETE' ? <Check size={13} /> : <Clock3 size={12} />}</span>
    <span className="ov-step-copy"><strong>{step.name}</strong><small>{step.note}</small></span>
    <span className="ov-step-state">{step.state === 'COMPLETE' ? <>已完成{step.completedAt && <> · <time dateTime={step.completedAt} title={overviewDate(step.completedAt, true)}>{overviewDate(step.completedAt)}</time></>}</> :
      step.state === 'ACTIVE' ? '进行中' : step.state === 'FAILED' ? '需处理' : '待处理'}</span>
  </li>)}</ol>;
}
function ActivityList({ b, compact = false }: { b: OverviewBinding; compact?: boolean }) {
  const rows = b.data?.activity.slice(0, compact ? 3 : 8) ?? [];
  return <div className="ov-activity"><div className="ov-section-heading"><h2>最近动态</h2><button type="button" className="ov-text-action" onClick={() => b.onPage('tasks')}>全部任务<ChevronRight size={13} /></button></div>
    {rows.length ? <ol>{rows.map(row => <li key={row.id}>
      <span className="ov-event-icon">{row.kind === 'EVIDENCE' ? <Link2 size={15} /> : row.kind === 'IMPORTED' ? <Upload size={15} /> : <FileCheck2 size={15} />}</span>
      <time dateTime={row.createdAt}>{overviewDate(row.createdAt, true)}</time>
      <button type="button" onClick={() => b.onAsset(row.assetId)}><strong>{activityLabel[row.kind]}</strong><span>{row.assetName}</span></button>
      <span className={`ov-activity-outcome${row.kind === 'EVIDENCE' ? ' is-evidence' : ''}`}>
        {row.kind === 'EVIDENCE' ? row.transactionHash ? `已存证 · ${row.transactionHash.slice(0, 10)}…${row.transactionHash.slice(-5)}` : '存证已确认' :
          row.kind === 'IMPORTED' ? '已完成模型入库' : row.kind === 'REPAIRED' ? '已生成修复候选' : row.kind === 'ADOPTED' ? '已采用修复方案' : '已保存资产与流程'}
      </span>
    </li>)}</ol> : <p className="ov-empty-inline">所选期间暂无处理动态。</p>}
  </div>;
}
