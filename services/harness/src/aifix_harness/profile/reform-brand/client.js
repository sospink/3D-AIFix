/**
 * Pinned native client loader's documented factory format. React comes from its
 * shared module table; no second React build, DOM replacement or upstream edits.
 */
globalThis.__ModuleLoader__.load({
  id: '@reform/aifix-agent-brand',
  factory(require) {
    const { createElement } = require('react');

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

    function apply(ctx) {
      ctx.slots.inject('sidebar.brand.mark', () =>
        ctx.slots.inject('sidebar.brand.name', function* () {
          yield ctx.slots.register({ name: 'sidebar.brand.mark', id: 'reform-mark' }, BrandMark);
          yield ctx.slots.register({ name: 'sidebar.brand.name', id: 'reform-name' }, BrandName);
        }));
      ctx.slots.inject('conversation.hero.brand.mark', () =>
        ctx.slots.register({ name: 'conversation.hero.brand.mark', id: 'reform-hero-mark' }, BrandMark));
    }

    return { inject: ['slots'], apply };
  },
});
