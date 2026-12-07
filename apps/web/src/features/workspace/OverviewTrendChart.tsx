import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { Chart, LineController, BarController, CategoryScale, LinearScale, PointElement, LineElement, BarElement, Tooltip, Filler, type Plugin, type ScriptableContext } from 'chart.js';
import type { OverviewStageCount, OverviewTrendPoint } from './overviewTypes';

Chart.register(LineController, BarController, CategoryScale, LinearScale, PointElement, LineElement, BarElement, Tooltip, Filler);
const INK = '#b4b4ba';
const LIME = '#e2e626';
const SILVER = '#c4c4ca';
const crosshair: Plugin<'line' | 'bar'> = {
  id: 'overviewCrosshair',
  afterDatasetsDraw(chart) {
    const active = chart.tooltip?.getActiveElements()[0];
    if (!active || chart.getDatasetMeta(0).type !== 'line') return;
    const { ctx, chartArea } = chart;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(active.element.x, chartArea.top);
    ctx.lineTo(active.element.x, chartArea.bottom);
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = '#dedee288';
    ctx.stroke();
    ctx.restore();
  },
};
function areaFill(color: 'silver' | 'lime') {
  return ({ chart }: ScriptableContext<'line'>) => {
    if (!chart.chartArea) return 'transparent';
    const fill = chart.ctx.createLinearGradient(0, chart.chartArea.top, 0, chart.chartArea.bottom);
    fill.addColorStop(0, color === 'lime' ? '#e2e62642' : '#c4c4ca35');
    fill.addColorStop(1, color === 'lime' ? '#e2e62603' : '#c4c4ca02');
    return fill;
  };
}

export function OverviewTrendChart({ trend, stages, mode = 'trend', compact = false }: {
  trend: OverviewTrendPoint[]; stages: OverviewStageCount[]; mode?: 'trend' | 'stages'; compact?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const reducedMotion = useReducedMotion();
  const [hidden, setHidden] = useState({ imported: false, archived: false });
  const [selected, setSelected] = useState<number | null>(null);
  const hasEvents = trend.some(point => point.imported > 0 || point.archived > 0);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const stageMode = mode === 'stages';
    const chart = new Chart<'line' | 'bar', number[], string>(element, {
      type: stageMode ? 'bar' : 'line',
      data: {
        labels: stageMode ? stages.map(stage => stage.label) : trend.map(point => point.date.slice(5)),
        datasets: stageMode ? [{
          label: '资产数', data: stages.map(stage => stage.count),
          backgroundColor: stages.map(stage => stage.key === 'ARCHIVED' ? LIME : stage.key === 'REVIEW' ? '#c8a9eb' : '#62626c'),
          borderRadius: 5, maxBarThickness: 38,
        }] : compact ? [{
          label: '流转记录', data: trend.map(point => point.imported + point.archived),
          borderColor: LIME, backgroundColor: areaFill('lime'), pointBackgroundColor: '#fcfcfc',
          pointBorderColor: LIME, pointRadius: 0, pointHoverRadius: 4, tension: .35, borderWidth: 2, fill: true,
        }] : [
          { label: '已导入', data: trend.map(point => point.imported), borderColor: SILVER, backgroundColor: areaFill('silver'),
            pointBackgroundColor: SILVER, pointRadius: compact ? 0 : 4, pointHoverRadius: 6, tension: .3, borderWidth: 1.6, fill: true, hidden: hidden.imported },
          { label: '已归档', data: trend.map(point => point.archived), borderColor: LIME, backgroundColor: areaFill('lime'),
            pointBackgroundColor: LIME, pointRadius: compact ? 0 : 4, pointHoverRadius: 6, tension: .3, borderWidth: 2, fill: true, hidden: hidden.archived },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        animation: reducedMotion ? false : { duration: 350 },
        interaction: { mode: 'index', intersect: false },
        layout: { padding: { top: 12, right: 12, bottom: 0, left: 0 } },
        scales: {
          x: { grid: { display: false }, border: { color: '#fcfcfc16' },
            ticks: { color: INK, maxRotation: 0, maxTicksLimit: compact ? 7 : 8, font: { size: compact ? 12 : 14, family: 'Helvetica Neue, PingFang SC, sans-serif' } } },
          y: { display: !compact, beginAtZero: true, suggestedMax: 3, border: { display: false, dash: [2, 3] },
            grid: { color: '#fcfcfc14', tickLength: 0 },
            ticks: { color: INK, precision: 0, padding: 12, maxTicksLimit: 4, font: { size: compact ? 11 : 14 } } },
        },
        plugins: {
          tooltip: { backgroundColor: '#27272bea', titleColor: '#fcfcfc', bodyColor: '#dedee2', cornerRadius: 12,
            titleFont: { size: 14, weight: 500 }, bodyFont: { size: 14 }, bodySpacing: 7,
            padding: 14, borderColor: '#fcfcfc55', borderWidth: 1, usePointStyle: true,
            boxWidth: 10, boxHeight: 10, displayColors: true,
            callbacks: { title: items => `日期  ${items[0]?.label ?? ''}` } },
        },
        onClick: (_event, elements) => { if (!stageMode && elements[0]) setSelected(elements[0].index); },
      },
      plugins: [crosshair],
    });
    return () => chart.destroy();
  }, [trend, stages, mode, hidden, reducedMotion, compact]);
  const point = selected === null ? null : trend[selected];
  return <div className={`ov-chart${compact ? ' is-compact' : ''}`}>
    {mode === 'trend' && !compact && <div className="ov-chart-legend" aria-label="趋势数据系列">
      <button type="button" aria-pressed={!hidden.imported} onClick={() => setHidden(value => ({ ...value, imported: !value.imported }))}>
        <span className="ov-dot is-silver" />已导入
      </button>
      <button type="button" aria-pressed={!hidden.archived} onClick={() => setHidden(value => ({ ...value, archived: !value.archived }))}>
        <span className="ov-dot is-lime" />已归档
      </button>
      {!hasEvents && <span className="ov-chart-zero">所选期间没有新增或归档记录</span>}
    </div>}
    <div className="ov-chart-canvas">
      <canvas ref={canvas} role="img" aria-label={mode === 'stages' ? '当前项目资产阶段分布，可展开数据明细' : compact ? '每日导入与归档合计流转记录趋势' : '所选期间每日新增资产和归档记录趋势，可展开数据明细'} />
    </div>
    {point && mode === 'trend' && <div className="ov-chart-selection" role="status">
      <span>{point.date}</span><span>导入 {point.imported}</span><span>归档 {point.archived}</span>
      <button type="button" onClick={() => setSelected(null)}>清除选择</button>
    </div>}
    {!compact && <details className="ov-data-details"><summary>数据明细</summary>
      <div className="ov-data-table-wrap"><table><caption className="sr-only">{mode === 'stages' ? '当前阶段资产数量' : '每日导入及归档记录'}</caption>
        <thead><tr>{(mode === 'stages' ? ['阶段', '资产数'] : ['日期', '已导入', '已归档']).map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{mode === 'stages' ? stages.map(stage => <tr key={stage.key}><td>{stage.label}</td><td>{stage.count}</td></tr>) :
          trend.map(row => <tr key={row.date}><td>{row.date}</td><td>{row.imported}</td><td>{row.archived}</td></tr>)}</tbody>
      </table></div>
    </details>}
  </div>;
}
