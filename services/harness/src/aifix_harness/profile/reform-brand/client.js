/**
 * Pinned native client loader's documented factory format. React comes from its
 * shared module table; no second React build, DOM replacement or upstream edits.
 */
globalThis.__ModuleLoader__.load({
  id: '@reform/aifix-agent-brand',
  factory(require) {
    const { createElement, useEffect, useState } = require('react');

    function BrandMark({ size = 24 }) {
      return createElement('img', {
        src: '/brand/reform-mark.svg', alt: 'RE:FORM',
        width: size, height: size, draggable: false,
        'data-reform-agent-brand': 'mark',
        style: { display: 'block', flexShrink: 0 },
      });
    }

    function BrandName() {
      return createElement('span', {
        'data-reform-agent-brand': 'name',
        style: {
          display: 'inline-flex', alignItems: 'center', gap: '8px',
          fontFamily: '"Helvetica Neue", Helvetica, sans-serif',
          whiteSpace: 'nowrap', lineHeight: '24px',
        },
      },
      createElement('span', {
        style: { fontSize: '18px', fontWeight: 600, letterSpacing: '-.5px' },
      }, 'RE:FORM'),
      createElement('span', {
        style: {
          fontSize: '9px', letterSpacing: '.08em', lineHeight: '18px',
          padding: '0 5px', borderRadius: '5px',
          color: '#e2e626', background: 'rgba(226,230,38,.1)',
        },
      }, 'AGENT'));
    }

    function registerReadOnlyViews(ctx) {
      const labels = globalThis.__REFORM_HISTORY_LABELS__ || {};
      const fragment = globalThis.location?.hash || '';
      const task = /^#task=([a-f0-9-]{36})$/i.exec(fragment)?.[1] || '';
      let focusedTask = '';
      function recordsFor(snapshot) {
        return snapshot.ids.map(id => snapshot.byId[id]).filter(row => row && !row.blank);
      }
      function useTaskFocus(snapshot) {
        const match = task && recordsFor(snapshot).find(row => row.id.startsWith(`plan-${task}-`));
        useEffect(() => {
          if (match && focusedTask !== task) {
            focusedTask = task;
            ctx.uiWorkspace.openSession(match.id);
          }
        }, [snapshot.phase, match?.id]);
        return task && snapshot.phase === 'ready' && !match;
      }
      function HistoryPicker({ useSessions }) {
        const snapshot = useSessions(value => value);
        const [query, setQuery] = useState('');
        const missing = useTaskFocus(snapshot);
        const records = recordsFor(snapshot).filter(row => {
          const label = labels[row.id] || {};
          return [row.displayTitle, row.id, label.assetName, label.projectName, label.planId, label.taskId]
            .some(value => String(value || '').toLowerCase().includes(query.trim().toLowerCase()));
        });
        return createElement('section', {
          'aria-label': '已有规划记录',
          'data-reform-console-ready': snapshot.phase === 'ready' ? 'true' : undefined,
          style: { width: '100%', maxWidth: '680px', margin: '0 auto', textAlign: 'left' },
        },
        createElement('h2', { style: { fontSize: '15px', fontWeight: 500, margin: '0 0 16px' } }, '选择规划记录'),
        createElement('input', { type: 'search', 'aria-label': '筛选规划记录',
          placeholder: '搜索资产、项目、方案或任务', value: query,
          onChange: event => setQuery(event.target.value),
          style: { width: '100%', boxSizing: 'border-box', marginBottom: '16px', padding: '12px 14px',
            borderRadius: '10px', border: '1px solid #55555c', background: '#242428', color: '#fcfcfc' } }),
        missing && createElement('p', { role: 'status', style: { color: '#f3c677', fontSize: '12px' } },
          '本次任务尚无保留轨迹，可查看其他已有记录。不会自动重新执行任务。'),
        snapshot.phase !== 'ready'
          ? createElement('p', { role: 'status', style: { color: '#a4a4aa' } }, '正在读取已有记录…')
          : records.length === 0
            ? createElement('p', { style: { color: '#a4a4aa', lineHeight: 1.8 } },
              query ? '没有匹配的规划记录。' : '暂无规划记录。在三维工作台生成修复方案后，可在这里查看对应过程。')
            : records.map((row, index) => createElement('button', {
              key: row.id, type: 'button',
              onClick: () => ctx.uiWorkspace.openSession(row.id),
              style: {
                display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px',
                width: '100%', padding: '16px', marginBottom: '8px', borderRadius: '12px',
                border: '1px solid rgba(252,252,252,.12)', background: '#242428',
                color: '#fcfcfc', textAlign: 'left', cursor: 'pointer', font: 'inherit',
              },
            },
            createElement('span', null, labels[row.id]?.assetName || row.displayTitle !== 'workspace'
              && row.displayTitle || `规划记录 ${index + 1}`,
            labels[row.id]?.projectName && createElement('small', {
              style: { display: 'block', color: '#a4a4aa', fontSize: '11px', marginTop: '6px' },
            }, labels[row.id].projectName)),
            createElement('small', { style: { color: '#a4a4aa', fontSize: '11px' } },
              new Date(row.updatedAt).toLocaleString('zh-CN')))));
      }

      function ReadOnlyHome({ hero, children, useSessions }) {
        if (!hero) return children;
        return createElement('div', {
          style: {
            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
            minHeight: '100%', width: '100%', padding: '32px 24px', boxSizing: 'border-box',
          },
        },
        createElement(BrandMark, { size: 40 }),
        createElement('h1', { style: { fontSize: '26px', fontWeight: 500, margin: '20px 0 10px' } }, '修复规划记录'),
        createElement('p', { style: { color: '#a4a4aa', fontSize: '13px', lineHeight: 1.8, margin: '0 0 32px' } },
          '查看 Agent 已记录的规划与工具执行过程。新的修复任务请在三维工作台发起。'),
        createElement(HistoryPicker, { useSessions }));
      }

      function ReadOnlyComposer({ useSessions }) {
        const snapshot = useSessions(value => value);
        const missing = useTaskFocus(snapshot);
        return createElement('section', {
          'data-reform-console-ready': snapshot.phase === 'ready' ? 'true' : undefined,
          style: { color: '#a4a4aa', fontSize: '12px', lineHeight: 1.8, padding: '12px 20px' },
        },
        createElement('p', { role: 'note', style: { margin: 0 } },
          missing ? '本次任务尚无保留轨迹，当前为其他历史记录。不会自动重新执行。'
            : '只读规划记录 · 此处不新建会话或发送指令。请在三维工作台发起修复。'),
        createElement('details', { style: { marginTop: '8px', maxHeight: '240px', overflow: 'auto' } },
          createElement('summary', { style: { cursor: 'pointer', marginBottom: '12px' } },
            '查找其他规划记录'),
          createElement(HistoryPicker, { useSessions })));
      }

      ctx.slots.inject('conversation.hero.frame', () => ctx.slots.register({
        name: 'conversation.hero.frame', id: 'reform-readonly-home', order: -100,
      }, ReadOnlyHome));
      ctx.slots.inject('conversation.hero.workspace', () => ctx.slots.register({
        name: 'conversation.hero.workspace', priority: -100,
      }, HistoryPicker));
      ctx.slots.inject('conversation.composer.bar', () => ctx.slots.register({
        name: 'conversation.composer.bar', priority: -100,
      }, ReadOnlyComposer));
    }

    function apply(ctx) {
      ctx.slots.inject('sidebar.brand.mark', () =>
        ctx.slots.inject('sidebar.brand.name', function* () {
          yield ctx.slots.register({ name: 'sidebar.brand.mark', id: 'reform-mark' }, BrandMark);
          yield ctx.slots.register({ name: 'sidebar.brand.name', id: 'reform-name' }, BrandName);
        }));
      ctx.slots.inject('conversation.hero.brand.mark', () =>
        ctx.slots.register({ name: 'conversation.hero.brand.mark', id: 'reform-hero-mark' }, BrandMark));
      if (!globalThis.__REFORM_PROJECT_CONSOLE__) registerReadOnlyViews(ctx);
    }

    return { inject: ['slots', 'uiWorkspace'], apply };
  },
});
