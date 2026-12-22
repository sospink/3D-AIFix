import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { Chart, LineController, CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Filler, type Plugin, type ScriptableContext } from 'chart.js';
import type { AdminPoint, ApiJvmMemory, ResourceTab } from './adminTypes';
import { HOST_MEMORY_LABEL, HOST_MEMORY_DESCRIPTION, JVM_MEMORY_DESCRIPTION, memorySizeLabel } from '../../domain/platformMemory';

Chart.register(LineController, CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Filler);
const cursorLine: Plugin<'line'> = {
  id: 'platformResourceCursor',
  afterDatasetsDraw(chart) {
    const active = chart.tooltip?.getActiveElements()[0];
    if (!active) return;
    const { ctx, chartArea } = chart;
    ctx.save(); ctx.beginPath(); ctx.setLineDash([4, 4]);
    ctx.moveTo(active.element.x, chartArea.top); ctx.lineTo(active.element.x, chartArea.bottom);
    ctx.strokeStyle = '#fcfcfc88'; ctx.lineWidth = 1; ctx.stroke(); ctx.restore();
  },
};
export const resourceLabels: Record<ResourceTab, [string, string]> = {
  compute: ['CPU 利用率', HOST_MEMORY_LABEL], storage: ['登记容量（MiB）', '已发布文件数'], api: ['API 请求', '服务端错误（5xx）'],
};
export function resourceValues(point: AdminPoint, mode: ResourceTab): [number | null, number | null] {
  if (mode === 'compute') return [point.cpuPercent, point.memoryPercent];
  if (mode === 'storage') return [point.storageBytes === null ? null : point.storageBytes / 1048576, point.fileCount];
  return [point.apiRequests, point.apiErrors];
}
export function monitorChartSeries(series: AdminPoint[], recentSeries: AdminPoint[]) {
  const observedDays = series.filter(point => point.samples > 0).length;
  const minute = observedDays < 2 && recentSeries.length > 0;
  return { minute, points: minute ? recentSeries : series, observedDays };
}
export function PlatformLoadChart({ series, recentSeries = [], mode, jvmMemory }: { series: AdminPoint[]; recentSeries: AdminPoint[]; mode: ResourceTab; jvmMemory?: ApiJvmMemory }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const reducedMotion = useReducedMotion();
  const [hidden, setHidden] = useState<[boolean, boolean]>([false, false]);
  const [tooltipActive, setTooltipActive] = useState(false);
  const labels = resourceLabels[mode];
  const { minute, points, observedDays } = monitorChartSeries(series, recentSeries);
  const latest = points.filter(point => point.samples > 0).at(-1);
  const latestValues = latest ? resourceValues(latest, mode) : null;
  useEffect(() => {
    if (!canvas.current) return;
    const fill = (index: number) => ({ chart }: ScriptableContext<'line'>) => {
      if (!chart.chartArea) return 'transparent';
      const gradient = chart.ctx.createLinearGradient(0, chart.chartArea.top, 0, chart.chartArea.bottom);
      gradient.addColorStop(0, index ? '#e2e62645' : '#c4c4ca35');
      gradient.addColorStop(1, index ? '#e2e62603' : '#c4c4ca02');
      return gradient;
    };
    const chart = new Chart<'line', (number | null)[], string>(canvas.current, {
      type: 'line',
      data: {
        labels: points.map(point => minute ? point.date.slice(11) : point.date.slice(5)),
        datasets: [0, 1].map(index => ({
          label: labels[index], data: points.map(point => resourceValues(point, mode)[index]),
          borderColor: index ? '#e2e626' : '#c4c4ca', backgroundColor: fill(index),
          pointBackgroundColor: index ? '#e2e626' : '#c4c4ca', pointRadius: 4, pointHoverRadius: 6,
          borderWidth: 1.8, tension: .3, fill: true, spanGaps: false, hidden: hidden[index],
          yAxisID: mode === 'storage' && index === 1 ? 'y2' : 'y',
        })),
      },
      plugins: [cursorLine],
      options: {
        responsive: true, maintainAspectRatio: false,
        animation: reducedMotion ? false : { duration: 260 },
        interaction: { mode: 'index', intersect: false },
        onHover: (_event, elements) => setTooltipActive(elements.length > 0),
        layout: { padding: { top: 12, right: 12 } },
        scales: {
          x: { grid: { display: false }, border: { color: '#fcfcfc55' }, ticks: {
            color: '#dedee2', maxRotation: 0, maxTicksLimit: 7, font: { size: 13, family: 'Helvetica Neue, PingFang SC, sans-serif' },
          } },
          y: { beginAtZero: true, max: mode === 'compute' ? 100 : undefined, border: { display: false, dash: [2, 3] },
            grid: { color: '#fcfcfc2c', tickLength: 0 }, ticks: {
              color: '#dedee2', precision: mode === 'storage' ? 1 : 0, padding: 12, maxTicksLimit: 6,
              stepSize: mode === 'compute' ? 20 : undefined, autoSkip: mode !== 'compute',
              font: { size: 13 }, callback: value => mode === 'compute' ? `${value}%` : String(value),
            } },
          y2: { display: mode === 'storage', position: 'right', beginAtZero: true, grid: { display: false },
            border: { display: false }, ticks: { color: '#c4c4ca', precision: 0, font: { size: 12 } } },
        },
        plugins: { tooltip: {
          backgroundColor: '#242428ed', borderColor: '#fcfcfc55', borderWidth: 1, cornerRadius: 12,
          padding: 12, titleFont: { size: 14, weight: 500 }, bodyFont: { size: 14 },
          bodySpacing: 7, usePointStyle: true, callbacks: {
            title: items => `${minute ? '采样时间' : '日期'}  ${items[0]?.label ?? ''}`,
            label: item => `${item.dataset.label}  ${Number(item.parsed.y).toLocaleString('zh-CN', { maximumFractionDigits: 1 })}${mode === 'compute' ? '%' : ''}`,
          },
        } },
      },
    });
    return () => { setTooltipActive(false); chart.destroy(); };
  }, [points, minute, mode, hidden, labels, reducedMotion]);
  return <div className="pc-chart">
    <div className="pc-chart-legend" aria-label="监控数据系列">
      {labels.map((label, index) => <button type="button" key={`${mode}-${label}`} aria-pressed={!hidden[index]}
        title={mode === 'compute' && index === 1 ? HOST_MEMORY_DESCRIPTION : undefined}
        onClick={() => setHidden(previous => index === 0 ? [!previous[0], previous[1]] : [previous[0], !previous[1]])}>
        <i className={index ? 'is-lime' : ''} />{label}
      </button>)}
      {mode === 'compute' ? <span className="pc-jvm-reading" title={JVM_MEMORY_DESCRIPTION}>
        API JVM 堆 <strong>{memorySizeLabel(jvmMemory?.heapUsedBytes)}</strong>
      </span> : <span>{minute ? '最近分钟采样' : mode === 'storage' ? '文件登记 · 日峰值' : '公开 API · 按日累计'}</span>}
    </div>
    <div className="pc-chart-canvas" onMouseLeave={() => setTooltipActive(false)}>
      <canvas ref={canvas} role="img" aria-label={`${labels[0]}与${labels[1]}的真实${minute ? '分钟' : '历史'}监控`} />
      {latest && latestValues && <div className={`pc-current-reading${tooltipActive ? ' is-hidden' : ''}`} aria-label="最新监控读数">
        <time>{latest.date.slice(5)}</time>
        {latestValues.map((value, index) => <div key={labels[index]}><i className={index ? 'is-lime' : ''} /><span>{mode === 'compute' ? index ? '物理内存' : 'CPU' : labels[index]}</span>
          <strong>{value === null ? '未采集' : `${value.toLocaleString('zh-CN', { maximumFractionDigits: 1 })}${mode === 'compute' ? '%' : ''}`}</strong></div>)}
      </div>}
    </div>
    {observedDays < 2 && <p className="pc-history-note">{minute ? `已采集 ${observedDays} 天，当前显示最近 ${points.length} 条分钟记录；接入前历史留空。` : observedDays ? '监控已开始采集，历史记录将持续累计；未采集日期留空。' : '尚无采样记录，采集开始后显示真实历史；未采集不按 0 处理。'}</p>}
  </div>;
}
