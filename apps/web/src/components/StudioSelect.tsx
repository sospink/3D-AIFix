import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}
interface Props {
  value: string;
  options: readonly SelectOption[];
  onValueChange: (value: string) => void;
  id?: string;
  name?: string;
  disabled?: boolean;
  required?: boolean;
  searchable?: boolean;
  placeholder?: string;
  className?: string;
  'aria-label'?: string;
  'aria-describedby'?: string;
}
interface Placement { left: number; width: number; top?: number; bottom?: number; maxHeight: number; }

/** Shared select for the original studio and real business pages. No OS popup is rendered. */
export function StudioSelect({
  value, options, onValueChange, id, name, disabled = false, required = false,
  searchable = options.length > 7, placeholder = '请选择', className = '',
  'aria-label': ariaLabel, 'aria-describedby': describedBy,
}: Props) {
  const uid = useId(), listId = `${uid}-list`;
  const trigger = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null), typing = useRef({ text: '', time: 0 });
  const [open, setOpen] = useState(false), [query, setQuery] = useState('');
  const [active, setActive] = useState(-1), [invalid, setInvalid] = useState(false);
  const [placement, setPlacement] = useState<Placement>({ left: 12, width: 220, top: 0, maxHeight: 280 });
  const selected = options.find(option => option.value === value);
  const visible = options.filter(option => option.label.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const optionId = (index: number) => `${uid}-option-${index}`;
  const close = (restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) trigger.current?.focus();
  };
  const start = () => {
    if (disabled) return;
    setQuery('');
    const index = options.findIndex(option => option.value === value && !option.disabled);
    setActive(index >= 0 ? index : options.findIndex(option => !option.disabled));
    setOpen(true);
  };
  const choose = (index: number) => {
    const option = visible[index];
    if (!option || option.disabled || disabled) return;
    setInvalid(false);
    onValueChange(option.value);
    close(true);
  };

  useEffect(() => { setInvalid(false); }, [value]);
  useEffect(() => { if (disabled) setOpen(false); }, [disabled]);
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const rect = trigger.current?.getBoundingClientRect();
      if (!rect) return;
      const below = window.innerHeight - rect.bottom - 20, above = rect.top - 20;
      const upward = below < Math.min(240, options.length * 36 + 16 + (searchable ? 44 : 0)) && above > below;
      const width = Math.min(Math.max(rect.width, 220), window.innerWidth - 24);
      setPlacement({
        left: Math.min(Math.max(12, rect.left), window.innerWidth - width - 12), width,
        ...(upward ? { bottom: window.innerHeight - rect.top + 8 } : { top: rect.bottom + 8 }),
        maxHeight: Math.max(80, Math.min(320, upward ? above : below)),
      });
    };
    place();
    const scrolling = (event: Event) => {
      if (event.target instanceof Node && panel.current?.contains(event.target)) return;
      place();
    };
    window.addEventListener('resize', place);
    window.addEventListener('scroll', scrolling, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', scrolling, true); };
  }, [open, options.length, searchable]);
  useEffect(() => {
    if (!open) return;
    if (searchable) search.current?.focus();
    const outside = (event: PointerEvent) => {
      const node = event.target as Node;
      if (!trigger.current?.contains(node) && !panel.current?.contains(node)) close();
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [open, searchable]);
  useEffect(() => {
    if (open && active >= 0) document.getElementById(optionId(active))?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const keys = (event: KeyboardEvent) => {
    if (disabled) return;
    if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); close(true); return; }
    if (event.key === 'Tab') { if (open) { trigger.current?.focus(); close(); } return; }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault(); event.stopPropagation();
      if (!open) { start(); return; }
      const enabled = visible.map((option, index) => option.disabled ? -1 : index).filter(index => index >= 0);
      if (!enabled.length) return;
      const position = enabled.indexOf(active);
      const next = event.key === 'Home' ? enabled[0] : event.key === 'End' ? enabled.at(-1)! :
        position < 0 ? (event.key === 'ArrowUp' ? enabled.at(-1)! : enabled[0]) :
          enabled[(position + (event.key === 'ArrowUp' ? -1 : 1) + enabled.length) % enabled.length];
      setActive(next); return;
    }
    const inSearch = event.target === search.current;
    if (event.key === 'Enter' || (event.key === ' ' && !inSearch)) {
      event.preventDefault(); event.stopPropagation();
      if (open) choose(active); else start();
      return;
    }
    if (!inSearch && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const now = Date.now();
      typing.current = { text: (now - typing.current.time < 700 ? typing.current.text : '') + event.key, time: now };
      if (!open) start();
      const index = options.findIndex(option => !option.disabled && option.label.toLocaleLowerCase().startsWith(typing.current.text.toLocaleLowerCase()));
      if (index >= 0) setActive(index);
    }
  };

  // Native modal dialogs live in the top layer. Keep their popup inside that
  // dialog's DOM/focus scope; other popups portal past clipped studio panels.
  const host = typeof document === 'undefined' ? null : trigger.current?.closest('dialog') ?? document.body;
  return <span className="studio-select">
    <button ref={trigger} id={id} type="button" role="combobox" aria-label={ariaLabel}
      aria-describedby={describedBy} aria-haspopup="listbox" aria-expanded={open}
      aria-controls={open ? listId : undefined} aria-activedescendant={open && active >= 0 ? optionId(active) : undefined}
      aria-required={required || undefined} aria-invalid={invalid || undefined} disabled={disabled}
      title={selected?.label} data-state={open ? 'open' : 'closed'}
      className={`studio-select-trigger ${className}`} onKeyDown={keys}
      onClick={() => open ? close() : start()}>
      <span className={`studio-select-value ${selected ? '' : 'is-placeholder'}`}>{selected?.label ?? placeholder}</span>
      <ChevronDown size={15} className="studio-select-chevron" aria-hidden="true" />
    </button>
    {(name || required) && <input className="studio-select-validation" type="text" tabIndex={-1} aria-hidden="true"
      name={name} value={value} required={required} disabled={disabled} onChange={() => {}}
      onInvalid={event => { event.preventDefault(); setInvalid(true); trigger.current?.focus(); }} />}
    {open && host && createPortal(<div ref={panel} className="studio-select-panel" style={placement} onKeyDown={keys}>
      {searchable && <div className="studio-select-search"><Search size={15} aria-hidden="true" />
        <input ref={search} type="search" role="searchbox" aria-label={`搜索${ariaLabel || '选项'}`}
          aria-controls={listId} aria-activedescendant={active >= 0 ? optionId(active) : undefined}
          value={query} placeholder="搜索选项…" onChange={event => {
            const next = event.target.value; setQuery(next);
            setActive(options.filter(option => option.label.toLocaleLowerCase().includes(next.trim().toLocaleLowerCase())).findIndex(option => !option.disabled));
          }} />
      </div>}
      <div id={listId} role="listbox" aria-label={ariaLabel || '可选项'} className="studio-select-options">
        {visible.length ? visible.map((option, index) => <div key={option.value} id={optionId(index)} role="option"
          aria-selected={option.value === value} aria-disabled={option.disabled || undefined}
          className={`studio-select-option ${index === active ? 'is-active' : ''} ${option.value === value ? 'is-selected' : ''}`}
          onPointerMove={() => { if (!option.disabled) setActive(index); }}
          onPointerDown={event => event.preventDefault()} onClick={() => choose(index)}>
          <span className="studio-select-check">{option.value === value && <Check size={15} aria-hidden="true" />}</span>
          <span className="studio-select-option-label">{option.label}</span>
        </div>) : <div className="studio-select-empty" role="status">没有匹配的选项</div>}
      </div>
    </div>, host)}
  </span>;
}
