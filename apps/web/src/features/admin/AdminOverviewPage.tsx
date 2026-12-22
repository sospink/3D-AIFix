import { IntegrationEditor } from "./IntegrationEditor";
import { usePlatformStatus } from '../platform/PlatformStatusProvider';

import { useState } from 'react';
import { AlertTriangle, ArrowUpRight, Check, CheckCircle2, ChevronRight, Circle, Monitor, RefreshCw, ShieldCheck } from 'lucide-react';
import { SlidingTabs } from '../../components/SlidingTabs';
import { OverviewSkeleton } from '../../components/Skeleton';
import { overviewDate } from '../../domain/workspaceOverview';
import { HOST_MEMORY_DESCRIPTION, JVM_MEMORY_DESCRIPTION, memorySizeLabel } from '../../domain/platformMemory';
import { ErrorState, Modal, Pagination, Pending, useRefresh, useRemote } from '../production/ui';
import { liveApi } from '../production/api';
import { AuditPage } from '../production/SettingsPages';
import type { AdminAttention, AdminOverview, AdminPanel, ResourceTab } from './adminTypes';
import { PlatformLoadChart, resourceLabels, resourceValues } from './PlatformLoadChart';
import { useAdminOverview } from './useAdminOverview';
import './AdminOverviewPage.css';

export function LiveAdminOverviewPage({ username, panel, openPanel, onUsers }: {
  username: string; panel?: AdminPanel; openPanel: (panel?: AdminPanel) => void; onUsers: () => void;
}) {
  const [days, setDays] = useState<7 | 30>(7);
  const remote = useAdminOverview(username, days);
  return <AdminOverviewPage data={remote.data} loading={remote.loading} error={remote.error}
    refresh={remote.refresh} days={days} setDays={setDays} panel={panel} openPanel={openPanel} onUsers={onUsers} />;
}

function AdminOverviewPage({ data, loading, error, refresh, days, setDays, panel, openPanel, onUsers }: {
  data: AdminOverview | null; loading: boolean; error: string; refresh: () => void;
  days: 7 | 30; setDays: (days: 7 | 30) => void; panel?: AdminPanel;
  openPanel: (panel?: AdminPanel) => void; onUsers: () => void;
}) {
  const [tab, setTab] = useState<ResourceTab>('compute');
  const platform = usePlatformStatus();
  const preset = platform.preset || data?.status.presetMode === true;
  const plannerName = preset ? '预置演示' : data?.model.name || '未配置模型';
  const openAttention = (item: AdminAttention) => openPanel(item.target === 'AUDIT' ? 'audit' :
    item.target === 'MODELS' ? 'models' : item.target === 'SYSTEM' ? 'system' : 'resources');
  const serviceItems = data ? [
    ['API', data.status.api], ['CPU Worker', data.status.worker], ['Harness', data.status.harness],
    ['MySQL', data.status.database], ['MinIO', data.status.storage],
  ] : [];
  return <section className="pc-page" aria-label="管理员平台控制台">
    <header className="pc-header">
      <div><div className="pc-title"><h1>工作概览</h1><span>PLATFORM CONTROL</span></div>
        <p>平台管理 · 资源、模型与访问策略的统一视图</p></div>
      <div className="pc-header-actions">
        <SlidingTabs value={String(days)} onChange={value => setDays(value === '30' ? 30 : 7)}
          ariaLabel="管理员监控周期" size="sm" fullWidth={false} showAmberDot={false}
          items={[{ id: '7', label: '近7天' }, { id: '30', label: '近30天' }]} />
        <button className="pc-refresh" type="button" aria-label="刷新平台监控" onClick={refresh} disabled={loading}><RefreshCw size={17} className={loading ? 'live-spin' : ''} /></button>
        <button className="pc-primary" type="button" onClick={() => openPanel('monitoring')}><Monitor size={17} />查看监控</button>
      </div>
    </header>
    {error && <div className="pc-error" role="alert"><span>{error}</span><button type="button" onClick={refresh}>重新加载</button></div>}
    {!data ? <OverviewSkeleton label="正在读取平台资源与配置" /> : <>
      <div className="pc-metrics" aria-label="平台真实统计">
        {([
          [data.metrics.executionNodes, '执行节点', () => openPanel('resources')],
          [data.metrics.modelRoutes, '启用模型路由', () => openPanel('models')],
          [data.metrics.enabledAccounts, '启用账号', onUsers],
          [data.metrics.attentionTotal, '需要关注', () => openPanel('attention')],
        ] as const).map(([value, title, action]) => <button type="button" key={title} onClick={action}><strong>{value.toLocaleString()}</strong><span>{title}</span></button>)}
      </div>
      <div className="pc-main-grid">
        <section className="pc-panel pc-resource-panel">
          <div className="pc-section-heading"><h2>资源负载</h2>
            <SlidingTabs value={tab} onChange={setTab} ariaLabel="平台资源监控类型" size="sm" showAmberDot={false} fullWidth={false}
              items={[{ id: 'compute', label: '算力' }, { id: 'storage', label: '存储' }, { id: 'api', label: 'API' }]} />
          </div>
          <PlatformLoadChart series={data.series} recentSeries={data.recentSeries} mode={tab} jvmMemory={data.jvmMemory} />
          <div className="pc-service-strip"><strong>服务连接</strong>{serviceItems.map(([name, state]) =>
            <button type="button" key={name} onClick={() => openPanel('resources')}><StateIcon ready={state === 'UP'} /><span>{name} {state === 'UP' ? '在线' : state === 'NOT_CONFIGURED' ? '未配置' : '未连接'}</span></button>)}
          </div>
        </section>
        <aside className="pc-panel pc-config-panel">
          <h2>模型与配置</h2>
          <div className="pc-model-label">{preset ? '方案来源' : '默认规划模型'}</div>
          <div className="pc-model-name"><strong title={plannerName}>{plannerName}</strong>
            <span className={`pc-tag ${preset || data.metrics.modelRoutes ? 'is-success' : ''}`}>{preset ? '本地' : data.metrics.modelRoutes ? '已启用' : '未就绪'}</span>
            <button className="pc-secondary" type="button" onClick={() => openPanel('models')}>管理模型<ChevronRight size={14} /></button>
          </div>
          <dl className="pc-config-rows">
            <dt>接入方式</dt><dd>{preset ? '本地方案与素材' : 'OpenAI 兼容接口'}</dd>
            <dt>执行框架</dt><dd>DeepSeek Harness</dd>
            <dt>API Key</dt><dd>{preset ? '无需密钥' : <><StatusDot ready={data.model.keyConfigured} />{data.model.keyConfigured ? '已配置' : '未配置'}</>}</dd>
            <dt>图像理解</dt><dd>{preset ? '预置说明' : <><StatusDot ready={data.model.visionEnabled} />{data.model.visionEnabled ? '已启用' : '未启用'}</>}</dd>
          </dl>
          <div className="pc-config-divider" />
          <div className="pc-section-heading"><h3>系统配置</h3><button type="button" className="pc-link" onClick={() => openPanel('system')}>查看配置<ChevronRight size={15} /></button></div>
          <dl className="pc-config-rows pc-system-rows">
            <dt>对象存储</dt><dd><StatusDot ready={data.settings.storageConfigured} />{data.settings.storageConfigured ? '已配置' : '未配置'}</dd>
            <dt>服务鉴权</dt><dd><StatusDot ready={data.settings.serviceAuthConfigured} />{data.settings.serviceAuthConfigured ? '已启用' : '待检查'}</dd>
            <dt>工具执行</dt><dd><StatusDot ready accent />受白名单限制</dd>
          </dl>
        </aside>
      </div>
      <section className="pc-panel pc-attention">
        <div className="pc-section-heading"><h2>需要关注 <span>({data.metrics.attentionTotal})</span></h2><button className="pc-link" type="button" onClick={() => openPanel('attention')}>查看全部<ChevronRight size={16} /></button></div>
        <div className="pc-attention-rows">
          {data.attention.slice(0, 2).map(item => <AttentionRow key={item.id} item={item} onOpen={() => openAttention(item)} />)}
          {!data.attention.length && <div className="pc-no-attention"><CheckCircle2 size={23} /><span>当前没有需要关注的平台事项</span><small>服务连接异常与近24小时账号变更会显示在这里。</small></div>}
        </div>
      </section>
      <footer className="pc-footer">
        <div>{[['API', data.status.api], ['计算服务', data.status.worker], ['存储', data.status.storage]].map(([name, status]) =>
          <button type="button" key={name} onClick={() => openPanel('resources')}><StateIcon ready={status === 'UP'} />{name} {status === 'UP' ? '已连接' : '未就绪'}</button>)}</div>
        <span>最近更新 {overviewDate(data.generatedAt)}<i />真实监控数据</span>
      </footer>
    </>}
    {panel && <AdminDetails key={`${panel}-${days}`} panel={panel} data={data} refresh={refresh} onClose={() => openPanel()} onUsers={onUsers} />}
  </section>;
}
function StateIcon({ ready }: { ready: boolean }) {
  return ready ? <CheckCircle2 size={17} className="pc-check" /> : <Circle size={15} className="pc-muted-icon" />;
}
function StatusDot({ ready, accent = false }: { ready: boolean; accent?: boolean }) {
  return <i className={`pc-status-dot ${ready ? accent ? 'is-accent' : 'is-success' : ''}`} />;
}
function AttentionRow({ item, onOpen }: { item: AdminAttention; onOpen: () => void }) {
  return <div className={`pc-attention-row ${item.severity === 'WARNING' ? 'is-warning' : ''}`}>
    {item.severity === 'WARNING' ? <AlertTriangle size={30} /> : <ShieldCheck size={29} />}
    <strong title={item.title}>{item.title}</strong>
    <span className="pc-attention-source" title={item.source}>{item.source}<span> · {item.occurredAt ? `最近变更 ${overviewDate(item.occurredAt)}` : '当前连接检查'}</span></span>
    <span className={`pc-tag ${item.severity === 'WARNING' ? 'is-warning' : ''}`}>{item.state}</span>
    <button type="button" className="pc-secondary" onClick={onOpen}>{item.target === 'AUDIT' ? '查看审计' : '查看详情'}<ChevronRight size={15} /></button>
  </div>;
}
function AdminDetails({ panel, data, refresh, onClose, onUsers }: {
  panel: AdminPanel; data: AdminOverview | null; refresh: () => void; onClose: () => void; onUsers: () => void;
}) {
  const names: Record<AdminPanel, string> = { resources: '资源统筹', models: '模型配置', system: '系统配置', monitoring: '数据监控', attention: '平台关注事项', audit: '平台审计记录' };
  const [tableMode, setTableMode] = useState<ResourceTab>('compute');
  const [page, setPage] = useState(1);
  const size = 8;
  const days = data?.days;
  const needsDetails = !!days && page > 1 && (panel === 'resources' || panel === 'attention');
  const detail = useRemote(`${panel}|${days}|${page}`, () => needsDetails
    ? liveApi.adminOverview(days!, undefined, panel === 'resources' ? page : 1, panel === 'attention' ? page : 1)
    : Promise.resolve(null));
  useRefresh(detail.reload, needsDetails, 15000);
  const rows = needsDetails ? detail.data : data;
  return <Modal title={names[panel]} onClose={onClose} wide>
    <div className="pc-detail">
      {panel === 'audit' ? <AuditPage initialSearch="USER_" />
        : panel === 'models' ? <IntegrationEditor initial="model" />
        : !data ? <Pending label="正在读取平台配置" /> : <>
        {panel === 'system' && <>
          <IntegrationEditor />

          <dl className="pc-detail-grid">
            <dt>对象存储</dt><dd>{data.settings.storageConfigured ? '已配置' : '未配置'} · {data.status.storage === 'UP' ? '连接正常' : '待检查'}</dd>
            <dt>服务间鉴权</dt><dd>{data.settings.serviceAuthConfigured ? '独立服务令牌已配置' : '令牌配置待检查'}</dd>
            <dt>工具执行</dt><dd>固定工具白名单 · 修复仍需人工确认</dd>
            <dt>单文件上限</dt><dd>{(data.settings.maxUploadBytes / 1048576).toLocaleString()} MiB</dd>
            <dt>采样与保留</dt><dd>每60秒采样，保留45天；不补造接入前历史</dd>

          </dl>
          <button type="button" className="pc-secondary" onClick={onUsers}><ShieldCheck size={15} />管理用户与权限<ArrowUpRight size={15} /></button>
        </>}
        {panel === 'resources' && <>
          <p className="pc-detail-note">执行节点按最近30秒有效心跳统计。CPU与内存监控属于API宿主机，未声称测量远程Worker或GPU。</p>
          <dl className="pc-detail-grid"><dt>在线执行节点</dt><dd>{data.metrics.executionNodes}</dd><dt>已发布文件</dt><dd>{data.settings.registeredFiles.toLocaleString()} 个</dd><dt>登记容量</dt><dd>{(data.settings.registeredStorageBytes / 1048576).toFixed(2)} MiB</dd></dl>
          <div className="pc-detail-table"><table><thead><tr><th>节点</th><th>声明能力</th><th>最后心跳</th></tr></thead><tbody>
            {rows?.nodes.map(node => <tr key={node.id}><td>{node.id}</td><td>{node.capabilities.join(' / ')}</td><td>{overviewDate(node.lastSeen, true)}</td></tr>)}
            {rows && !rows.metrics.executionNodes && <tr><td colSpan={3}>暂无在线执行节点，请检查Runner进程与服务连接。</td></tr>}
          </tbody></table></div>
          <p className="pc-detail-note">登记容量来自已发布文件元数据，不等于物理磁盘占用或MinIO剩余容量。</p>
        </>}
        {panel === 'monitoring' && <>
          <div className="pc-detail-intro"><Monitor size={20} /><span>采集范围：API宿主机 / 已发布文件登记 / 公开API（不包含内部领取轮询与本概览刷新）。</span></div>
          <p className="pc-detail-note">{HOST_MEMORY_DESCRIPTION}</p>
          <dl className="pc-detail-grid">
            <dt>API JVM 堆已用</dt><dd>{memorySizeLabel(data.jvmMemory?.heapUsedBytes)}</dd>
            <dt>已提交给堆</dt><dd>{memorySizeLabel(data.jvmMemory?.heapCommittedBytes)}</dd>
            <dt>JVM 堆上限</dt><dd>{data.jvmMemory?.heapMaxBytes === null ? '运行时未指定' : memorySizeLabel(data.jvmMemory?.heapMaxBytes)}</dd>
            <dt>JVM 非堆已用</dt><dd>{memorySizeLabel(data.jvmMemory?.nonHeapUsedBytes)}</dd>
          </dl>
          <p className="pc-detail-note">{JVM_MEMORY_DESCRIPTION} JVM读数随概览刷新，不是历史采样曲线。</p>
          <SlidingTabs value={tableMode} onChange={setTableMode} ariaLabel="监控明细类型" fullWidth={false} size="sm" showAmberDot={false} items={[{ id: 'compute', label: '算力' }, { id: 'storage', label: '存储' }, { id: 'api', label: 'API' }]} />
          <div className="pc-detail-table"><table><thead><tr><th>日期</th><th>{resourceLabels[tableMode][0]}</th><th>{resourceLabels[tableMode][1]}</th><th>采样数</th></tr></thead><tbody>
            {data.series.slice().reverse().slice((page - 1) * size, page * size).map(point => <tr key={point.date}><td>{point.date}</td>{resourceValues(point, tableMode).map((value, index) => <td key={index}>{value === null ? '未采集' : `${value.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}${tableMode === 'compute' ? '%' : ''}`}</td>)}<td>{point.samples}</td></tr>)}
          </tbody></table></div>
          <p className="pc-detail-note">采集开始：{data.firstSampleAt ? overviewDate(data.firstSampleAt, true) : '等待首次采集'}。内存包含操作系统缓存；未采集日期保留为空，不绘制虚假趋势。</p>
        </>}
        {panel === 'attention' && <div className="pc-detail-attention">
          <p className="pc-detail-note">当前服务异常及最近24小时账号审计事件。审计事件是事实记录，不表示存在未经确认的安全事故。</p>
          {rows?.attention.map(item => <div key={item.id}><strong>{item.title}</strong><span>{item.source}</span><time>{item.occurredAt ? overviewDate(item.occurredAt, true) : '当前检查'}</time><span className="pc-tag">{item.state}</span></div>)}
          {rows && !rows.metrics.attentionTotal && <p>当前没有需要关注的平台事项。</p>}
        </div>}
        {needsDetails && (detail.error ? <ErrorState error={detail.error} retry={detail.reload} /> : !rows && <Pending />)}
        {['resources','monitoring','attention'].includes(panel) && <Pagination page={page} size={size}
          total={panel === 'monitoring' ? data.series.length : panel === 'resources' ? rows?.metrics.executionNodes : rows?.metrics.attentionTotal} change={setPage} />}
        <footer className="pc-detail-actions"><button type="button" className="pc-secondary" onClick={() => { refresh(); if (needsDetails) detail.reload(); }}><RefreshCw size={15} />刷新服务状态</button><button type="button" className="pc-primary" onClick={onClose}><Check size={15} />完成</button></footer>
      </>}
    </div>
  </Modal>;
}
