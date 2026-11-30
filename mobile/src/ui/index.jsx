import { createContext, useContext, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router';
import { Icon } from './icons.jsx';
import { Illustration } from './illustrations.jsx';
import { haptic } from './haptics.js';
import { CountUp } from './motion.jsx';
import './ui.css';

export { Icon, BrandMark } from './icons.jsx';
export { Illustration } from './illustrations.jsx';
export { CountUp, HoldButton, useCountUp, prefersReducedMotion } from './motion.jsx';
export { haptic, HAPTICS } from './haptics.js';
const FeedbackContext = createContext(null);
const overlays = [];
export function closeTopOverlay() { const close = overlays.at(-1); if (!close) return false; close(); return true; }
export function UIProvider({ children }) {
  const [toast, setToast] = useState(null);
  const sequence = useRef(0);
  const show = useRef(message => setToast({ message, key: ++sequence.current }));
  return <FeedbackContext.Provider value={show.current}>{children}{toast && <Toast key={toast.key} onDismiss={() => setToast(null)}>{toast.message}</Toast>}</FeedbackContext.Provider>;
}
export function useToast() { return useContext(FeedbackContext); }
export function Success({ children }) {
  const show = useToast();
  useEffect(() => { if (children && show) show(children); }, [children, show]);
  return children && !show ? <Toast>{children}</Toast> : null;
}
const cx = (...names) => names.filter(Boolean).join(' ');
// Button. variant: primary | secondary | ghost | danger ("quiet" and "destructive" are old aliases).
// size "sm" is still a 48 px target. block = full width. reason explains a disabled button.
// Pressing moves the button down 2 px; only primary gives a light haptic. Ember is never a button colour.
const VARIANTS = { primary: 'primary', secondary: 'secondary', ghost: 'ghost', quiet: 'ghost', danger: 'danger', destructive: 'danger' };
export function Button({ children, variant = 'primary', size, block = false, loading = false, disabled, reason, to, className = '', onClick, ...props }) {
  const kind = VARIANTS[variant] || 'primary', reasonId = useId();
  const classes = cx('ui-button', `ui-button--${kind}`, size === 'sm' && 'ui-button--sm', block && 'ui-button--block', className);
  const press = event => { if (kind === 'primary') haptic('light'); onClick?.(event); };
  if (to) return <Link className={classes} to={to} onClick={press} {...props}>{children}</Link>;
  const why = disabled && reason;
  const button = <button type="button" className={classes} disabled={disabled || loading} aria-busy={loading || undefined} aria-describedby={why ? reasonId : undefined} onClick={press} {...props}>{loading && <span className="button-busy" aria-hidden="true"/>}{children}</button>;
  return why ? <>{button}<p id={reasonId} className="ui-button-reason">{reason}</p></> : button;
}
// error (from the form) wins over the blur-time message produced by validate(value).
export function TextField({ id: givenId, label, error: formError, help, type = 'text', className = '', onChange, onBlur, validate, clearable = false, ...props }) {
  const generated = useId(), id = givenId || generated;
  const [visible, setVisible] = useState(false), [typed, setTyped] = useState(''), [touched, setTouched] = useState('');
  const input = useRef(null), error = formError || touched;
  useEffect(() => { const form = input.current?.form; const reset = () => { setVisible(false); setTyped(''); setTouched(''); }; form?.addEventListener('reset', reset); return () => form?.removeEventListener('reset', reset); }, []);
  const password = type === 'password', rules = password && props.autoComplete === 'new-password';
  return <div className={`ui-field field ${className}`}>
    <label htmlFor={id}>{label}</label><div className="ui-input-row">
      <input ref={input} id={id} type={password && visible ? 'text' : type} aria-invalid={Boolean(error)} aria-describedby={error || help || rules ? `${id}-help` : undefined}
        onChange={event => { setTyped(event.target.value); if (touched) setTouched(validate?.(event.target.value) || ''); onChange?.(event); }}
        onBlur={event => { if (validate) setTouched(validate(event.target.value) || ''); onBlur?.(event); }} {...props}/>
      {clearable && !password && typed && !props.disabled && <button className="ui-eye" type="button" aria-label={`Clear ${label.toLowerCase()}`} onClick={() => {
        const node = input.current, set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        set.call(node, ''); node.dispatchEvent(new Event('input', { bubbles: true })); setTyped(''); node.focus();
      }}><Icon name="close"/></button>}
      {password && <button className="ui-eye" type="button" disabled={props.disabled} aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`} aria-pressed={visible} onClick={() => setVisible(old => !old)}><Icon name={visible ? 'eye-off' : 'eye'}/></button>}
    </div>{(error || help || rules) && <p id={`${id}-help`} role={error ? 'alert' : undefined} className={`field-help ${error ? 'error-text' : ''}`}>{error || (rules && typed ? `${[...typed].length >= 10 && [...typed].length <= 128 ? 'Length is OK.' : 'Use 10–128 characters.'} Spaces are allowed.` : help || 'Use 10–128 characters. Spaces are allowed.')}</p>}
  </div>;
}
// SelectField: native select (best for one-handed use and TalkBack), 52 px, label above, optional help line.
export function SelectField({ id: givenId, label, help, options, className = '', ...props }) {
  const generated = useId(), id = givenId || generated;
  return <div className={`ui-field field ${className}`}>
    <label htmlFor={id}>{label}</label>
    <div className="ui-input-row ui-select"><select id={id} aria-describedby={help ? `${id}-help` : undefined} {...props}>
      {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select><Icon name="chevron"/></div>
    {help && <p id={`${id}-help`} className="field-help">{help}</p>}
  </div>;
}
export function Switch({ label, ...props }) {
  return <label className="ui-switch"><span>{label}</span><input type="checkbox" role="switch" {...props} onChange={event => { haptic('light'); props.onChange?.(event); }}/><span className="ui-switch-track" aria-hidden="true"/></label>;
}
// Chip: filter or choice, 48 px high, radius 8. selected = accent-dim + check.
export function Chip({ selected = false, children, className = '', ...props }) { return <button type="button" className={cx('ui-chip', className)} aria-pressed={selected} {...props}>{selected && <Icon name="check"/>}{children}</button>; }
// SegmentedControl: single choice that switches a view. options are strings or { value, label }.
export function SegmentedControl({ label, options, value, onChange, className = '' }) {
  return <div className={cx('ui-segmented', className)} role="group" aria-label={label}>{options.map(option => {
    const { value: v, label: text } = typeof option === 'string' ? { value: option, label: option } : option;
    return <button key={v} type="button" aria-pressed={value === v} onClick={() => { if (value !== v) { haptic('light'); onChange(v); } }}>{text}</button>;
  })}</div>;
}
// Tabs: sections of one screen (role=tablist). Arrow keys, Home and End move between tabs.
// Pair with <TabPanel id={same id} value={current}> for the content.
export function Tab({ selected = false, children, className = '', ...props }) {
  return <button type="button" role="tab" aria-selected={selected} tabIndex={selected ? 0 : -1} className={cx('ui-tab', className)} {...props}>{children}</button>;
}
export function Tabs({ id, label, tabs, value, onChange, className = '' }) {
  const generated = useId(), base = id || generated, refs = useRef([]);
  const items = tabs.map(t => (typeof t === 'string' ? { value: t, label: t } : t));
  const select = index => { const tab = items[(index + items.length) % items.length]; refs.current[items.indexOf(tab)]?.focus(); if (tab.value !== value) { haptic('light'); onChange(tab.value); } };
  const keys = index => event => {
    const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: items.length - 1 }[event.key];
    if (next !== undefined) { event.preventDefault(); select(next); }
  };
  return <div className={cx('ui-tablist', className)} role="tablist" aria-label={label}>{items.map((t, i) =>
    <Tab key={t.value} id={`${base}-tab-${t.value}`} aria-controls={`${base}-panel`} ref={node => { refs.current[i] = node; }} selected={t.value === value} onClick={() => select(i)} onKeyDown={keys(i)}>{t.label}</Tab>)}</div>;
}
export function TabPanel({ id, value, children, className = '' }) {
  return <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${value}`} className={cx('ui-tabpanel', className)}>{children}</div>;
}
// Card: raised surface, radius 16. elevation: raised (default) | raised-2 | flat.
// With `to` or `onClick` it becomes a tappable link/button with a pressed state.
export function Card({ to, onClick, as: Tag = 'article', elevation = 'raised', className = '', children, ...props }) {
  const classes = cx('ui-card', elevation !== 'raised' && `ui-card--${elevation}`, (to || onClick) && 'ui-card--tap', className);
  if (to) return <Link className={classes} to={to} {...props}>{children}</Link>;
  if (onClick) return <button type="button" className={classes} onClick={onClick} {...props}>{children}</button>;
  return <Tag className={classes} {...props}>{children}</Tag>;
}
// Hero: the one big element per screen, in Barlow Condensed. title = the page h1 (display 40
// alone, 32 above a figure); value/unit/label = the hero figure. tone: ink (default) |
// accent (territory) | ember (records, personal bests, season results only).
// aside sits beside the title (e.g. bell and avatar); children follow (supporting stats, states).
export function HeroFigure({ value, unit, label, count = false, decimals = 0 }) {
  return <div className="ui-hero-figure-wrap"><p className="ui-hero-figure"><span className="ui-hero-value">{count && Number.isFinite(value) ? <CountUp value={value} decimals={decimals}/> : value}</span>{unit && <> <span className="ui-hero-unit">{unit}</span></>}</p>
    {label && <p className="ui-hero-label">{label}</p>}</div>;
}
// Keyboard and switch access: the first stop after the hero is a skip link to the screen's primary action, which
// sits at the bottom edge (ActionBar) and is otherwise last in the tab order. Hidden until focused; absent when the
// screen has no enabled action. Visual and reading order stay top to bottom.
function SkipToAction() {
  const ref = useRef(null), [target, setTarget] = useState('');
  const find = () => {
    // Tabs stay mounted while hidden (Shell keeps each .route-page), so look only inside this screen's own page.
    const bar = (ref.current?.closest('.route-page, main') || document).querySelector('.ui-action-bar');
    const buttons = bar ? [...bar.querySelectorAll('.ui-button:not(:disabled)')] : [];
    return buttons.filter(b => b.classList.contains('ui-button--primary')).at(-1) || buttons.at(-1) || null;
  };
  useEffect(() => { const name = find()?.textContent.trim() || ''; if (name !== target) setTarget(name); });
  return <a ref={ref} href="#main" className="ui-skip" hidden={!target} onClick={event => { event.preventDefault(); find()?.focus(); }}>Skip to {target}</a>;
}
// large: a title with no figure is shown at display 40; pass large={false} when a figure arrives later.
export function Hero({ title, eyebrow, value, unit, label, lead, tone = 'ink', count = false, decimals = 0, aside, large, children, className = '' }) {
  const figure = value !== undefined && value !== null && value !== '';
  return <header className={cx('ui-hero', `ui-hero--${tone}`, (large ?? (!figure && !children)) && 'ui-hero--title-only', className)}>
    {(title || eyebrow || aside) && <div className="ui-hero-top"><div className="ui-hero-heading">{eyebrow && <p className="ui-hero-eyebrow">{eyebrow}</p>}{title && <h1 className="ui-hero-title">{title}</h1>}</div>{aside}</div>}
    {figure && <HeroFigure value={value} unit={unit} label={label} count={count} decimals={decimals}/>}
    {lead && <p className="ui-hero-lead">{lead}</p>}
    {children}
    <SkipToAction/>
  </header>;
}
// Stat: one big number + its label, outside a grid (hero support rows, cards). Wrap several in StatRow.
export function Stat({ value, unit, label, tone, size = 'md', count = false, className = '' }) {
  return <div className={cx('ui-statline', `ui-statline--${size}`, tone && `ui-statline--${tone}`, className)}>
    <span className="ui-statline-value">{count && Number.isInteger(value) ? <CountUp value={value}/> : value}{unit && <span className="ui-statline-unit"> {unit}</span>}</span>
    <span className="ui-statline-label">{label}</span></div>;
}
// splitUnit('12.4 km') -> ['12.4', 'km'] so a hero or stat can size the unit separately.
export const splitUnit = label => { const text = String(label ?? ''), at = text.lastIndexOf(' '); return at > 0 ? [text.slice(0, at), text.slice(at + 1)] : [text, '']; };
export function StatRow({ label, children, className = '' }) { return <div className={cx('ui-stat-row', className)} role="group" aria-label={label}>{children}</div>; }
// Progress: role=progressbar, 0–100. variant bar (default) or ring (children go in the centre).
// tone: accent | warn | danger | ember. The fill moves with transform only.
export function Progress({ value = 0, max = 100, label, valueText, variant = 'bar', size = 64, tone = 'accent', children, className = '' }) {
  const pct = max > 0 && Number.isFinite(value) ? Math.max(0, Math.min(100, Math.round(value / max * 100))) : 0;
  const a11y = { role: 'progressbar', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct, 'aria-valuetext': valueText };
  if (variant === 'ring') {
    const r = 20, c = 2 * Math.PI * r;
    return <div className={cx('ui-progress-ring', `ui-progress--${tone}`, className)} style={{ width: size, height: size }} {...a11y}>
      <svg viewBox="0 0 48 48" aria-hidden="true"><circle className="ui-progress-track" cx="24" cy="24" r={r}/>
        <circle className="ui-progress-fill" cx="24" cy="24" r={r} strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} transform="rotate(-90 24 24)"/></svg>
      {children && <span className="ui-progress-centre" aria-hidden="true">{children}</span>}
    </div>;
  }
  const shown = pct > 0 ? Math.max(pct, 2) : 0;
  return <div className={cx('ui-progress-bar', `ui-progress--${tone}`, className)} {...a11y}><span style={{ transform: `scaleX(${shown / 100})` }}/></div>;
}
// ActionBar: the screen's primary action pinned to the bottom edge for one-handed reach.
// Render it AFTER the page <section> (return a fragment) so it rests at the bottom of a
// short page and sticks above the tab bar while a long one scrolls. note = short status text
// (a string is announced politely) or a node such as an error notice, shown above the buttons.
export function ActionBar({ children, note, className = '' }) {
  return <div className={cx('ui-action-bar', className)}>{note && (typeof note === 'string' ? <span className="ui-action-note small" role="status">{note}</span> : note)}<div className="ui-action-buttons">{children}</div></div>;
}
// StatTile belongs inside StatGrid (a <dl>): caption label, tabular number, unit, optional delta chip.
export function StatGrid({ children, className = '', ...props }) { return <dl className={`ui-stat-grid ${className}`} {...props}>{children}</dl>; }
export function StatTile({ label, value, unit, delta, tone, count = false, className = '' }) {
  return <div className={`ui-stat ${tone ? `ui-stat--${tone}` : ''} ${className}`}><dt>{label}</dt>
    <dd><span className="ui-stat-value">{count && Number.isInteger(value) ? <CountUp value={value}/> : value}</span>{unit && <> <span className="ui-stat-unit">{unit}</span></>}{delta && <> <span className="ui-delta">{delta}</span></>}</dd></div>;
}
// Banner: calm sticky strip for offline, syncing and limited-GPS states. tone: info | offline | syncing | warn | error.
export function Banner({ children, tone = 'info', action, onAction, onDismiss, className = '' }) {
  return children ? <div className={`ui-banner ui-banner--${tone} ${className}`} role={tone === 'error' ? 'alert' : 'status'}>
    <Icon name="warning"/><span>{children}</span>{action && <button type="button" onClick={onAction}>{action}</button>}
    {onDismiss && <button type="button" aria-label="Dismiss banner" onClick={onDismiss}><Icon name="close"/></button>}
  </div> : null;
}
// ListRow: 56+ px; leading icon name or node (avatar), label + subtitle, trailing value/node, chevron unless chevron={false}.
export function ListRow({ to, label, subtitle, value, icon, leading, trailing, chevron = true, children, ...props }) {
  const content = <>{leading || (icon && <Icon name={icon}/>)}<span className="ui-row-label">{label}{subtitle && <span className="ui-row-sub">{subtitle}</span>}{children}</span>{value && <span className="ui-row-value" dir="auto">{value}</span>}{trailing}{chevron && <Icon name="chevron"/>}</>;
  return to ? <Link className="ui-row" to={to} {...props}>{content}</Link> : <button type="button" className="ui-row" {...props}>{content}</button>;
}
// Section: a titled group. Default = grouped list surface (rows inside a card, small label above).
// plain = open content block with a headline title (no surface). aside = short text at the right of the title.
export function Section({ title, aside, plain = false, className = '', children }) {
  return <section className={`ui-section ${plain ? 'ui-section--plain' : ''} ${className}`.replace(/\s+/g, ' ').trim()}>
    {title && <h2 className="ui-section-title">{title}{aside && <span>{aside}</span>}</h2>}<div className="ui-section-body">{children}</div></section>;
}
// One overlay layer: joins the back-button stack (closeTopOverlay), makes the app behind inert, moves focus in
// ([data-autofocus] first, else the first control) and back out on close, traps Tab and closes on Escape.
// Shared by Sheet/Dialog and the celebration takeover.
export function useOverlay(panel, onClose) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement, close = () => closeRef.current();
    overlays.push(close);
    // The app behind is inert while ANY overlay is open. Recomputed from the stack on close, so overlays
    // that close out of order (both unmounting in one commit) can never leave the app untappable.
    const app = document.querySelector('.app-shell');
    if (app) app.inert = true;
    const controls = () => [...panel.current.querySelectorAll('button:not(:disabled), a[href], input:not(:disabled), select, textarea, [tabindex="0"]')];
    (panel.current.querySelector('[data-autofocus]') || controls()[0] || panel.current).focus();
    function keydown(event) {
      if (overlays.at(-1) !== close) return;
      if (event.key === 'Escape') { event.preventDefault(); close(); }
      if (event.key === 'Tab') {
        const items = controls(), first = items[0], last = items.at(-1);
        if (!first) { event.preventDefault(); panel.current.focus(); }
        else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    }
    document.addEventListener('keydown', keydown);
    return () => {
      overlays.splice(overlays.indexOf(close), 1); document.removeEventListener('keydown', keydown);
      const shell = document.querySelector('.app-shell'); if (shell) shell.inert = overlays.length > 0;
      if (!overlays.length || previous?.isConnected) previous?.focus?.();
    };
  }, [panel]);
}
function Modal({ title, children, onClose, sheet = false }) {
  const titleId = useId(), panel = useRef(null);
  useOverlay(panel, onClose);
  // Drag-to-dismiss on the grabber: only transform changes while dragging; release past 96 px closes.
  const drag = useRef(null);
  const dragProps = !sheet ? {} : {
    onPointerDown: event => { drag.current = event.clientY; event.currentTarget.setPointerCapture?.(event.pointerId); },
    onPointerMove: event => { if (drag.current === null) return; const dy = Math.max(0, event.clientY - drag.current); panel.current.style.transform = `translateY(${dy}px)`; },
    onPointerUp: event => {
      if (drag.current === null) return; const dy = event.clientY - drag.current; drag.current = null;
      panel.current.style.transform = ''; if (dy > 96) onClose();
    },
    onPointerCancel: () => { drag.current = null; panel.current.style.transform = ''; },
  };
  return createPortal(<div className="ui-scrim" onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={panel} className={sheet ? 'ui-sheet' : 'ui-dialog'} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
      {sheet && <div className="ui-grabber" data-testid="sheet-grabber" aria-hidden="true" {...dragProps}><span/></div>}
      <div className="ui-modal-heading"><h2 id={titleId}>{title}</h2><button type="button" className="ui-icon-button" aria-label="Close" onClick={onClose}><Icon name="close"/></button></div>{children}
    </div></div>, document.body);
}
export function Sheet(props) { return <Modal {...props} sheet/>; }
export function Dialog(props) { return <Modal {...props}/>; }
export function Toast({ children, onDismiss }) {
  const [visible, setVisible] = useState(true), dismiss = useRef(onDismiss); dismiss.current = onDismiss;
  useEffect(() => { setVisible(true); const timer = setTimeout(() => { setVisible(false); dismiss.current?.(); }, 4000); return () => clearTimeout(timer); }, [children]);
  return visible ? <div className="ui-toast" role="status"><span>{children}</span><button type="button" aria-label="Dismiss message" onClick={() => { setVisible(false); onDismiss?.(); }}><Icon name="close"/></button></div> : null;
}
export function InlineNotice({ children, error = false, action, onAction, onDismiss, className = '' }) {
  return children ? <div className={`ui-notice ${error ? 'ui-notice--error' : ''} ${className}`} role={error ? 'alert' : 'status'}>
    {error && <Icon name="warning"/>}<span>{children}</span>{action && <button type="button" onClick={onAction}>{action}</button>}{onDismiss && <button type="button" aria-label="Dismiss notice" onClick={onDismiss}><Icon name="close"/></button>}
  </div> : null;
}
// shape: lines (default) | row (avatar + two lines, repeated by `lines`) | card (block) | stat (tile grid). Mirrors final layouts.
export function Skeleton({ label = 'Loading…', lines = 3, shape = 'lines' }) {
  return <div className={`ui-skeleton ui-skeleton--${shape}`} role="status"><span className="sr-only">{label}</span>{Array.from({ length: shape === 'card' ? 1 : lines }, (_, i) => shape === 'row' ? <span key={i} className="ui-skeleton-row" aria-hidden="true"><span/><span/></span> : <span key={i} aria-hidden="true"/>)}</div>;
}
// art = illustration name (runs, friends, teams, goals, gear, challenges, notifications, records, history,
// search, offline). compact = inline empty line inside another surface (no card; a 56 px illustration beside the text).
export function EmptyState({ title, children, action, art, compact = false, className = '' }) {
  return <div className={cx('ui-empty', compact && 'ui-empty--compact', className)}>{art && <Illustration name={art} size={compact ? 56 : 96}/>}<div className="ui-empty-text">{title && <h2>{title}</h2>}<p>{children}</p></div>{action}</div>;
}
// Offline is shown with the shared offline illustration: when the phone reports no network, when the message
// is a connection failure, or when offline is passed. compact (inside a section) keeps it to the text.
const connectionText = /offline|connection|reach the server/i;
export function ErrorState({ children, onRetry, label = 'Retry', title, offline, compact = false }) {
  const away = !compact && (offline ?? ((typeof navigator !== 'undefined' && navigator.onLine === false) || (typeof children === 'string' && connectionText.test(children))));
  return <div className={cx('ui-error', away && 'ui-error--offline')}>{away && <Illustration name="offline" size={96}/>}{title && <h2>{title}</h2>}<InlineNotice error>{children}</InlineNotice>{onRetry && <Button variant="secondary" size="sm" onClick={onRetry}>{label}</Button>}</div>;
}
export function Avatar({ id = 0, color = '#1F5A46', size = 48 }) {
  return <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" className="ui-avatar"><path d="M24 2 43 13v22L24 46 5 35V13Z" fill={color}/><g transform={`rotate(${(id % 6) * 60} 24 24)`} fill="none" stroke="#F3EEE4" strokeWidth="3">{id < 6 ? <path d="M13 31 24 13l11 18M18 24h12"/> : <><path d="m13 17 11 17 11-17M17 24h14"/><path d="M24 10v5"/></>}</g></svg>;
}
export function Screen({ title, onBack, children, bottom, className = '', scrollRef, onScroll }) {
  const [scrolled, setScrolled] = useState(false);
  return <div className={`app-shell ui-screen ${className}`}>
    <header className={`ui-header ${scrolled ? 'is-scrolled' : ''}`}>
      {onBack && <button className="ui-icon-button" type="button" aria-label="Back" onClick={onBack}><Icon name="back"/></button>}
      <span className="ui-header-title">{title}</span>
    </header>
    <main id="main" ref={scrollRef} onScroll={event => { setScrolled(event.currentTarget.scrollTop > 0); onScroll?.(event); }}>{children}</main>{bottom}
  </div>;
}
export function TabBar({ tabs, active, onSelect }) { return <nav className="ui-tabs" aria-label="Main navigation">{tabs.map(tab => <Link key={tab.to} to={tab.to} onClick={event => onSelect?.(event, tab)} aria-current={active === tab.to ? 'page' : undefined}><span className="ui-tab-icon"><Icon name={tab.icon}/>{tab.badge>0&&<span className="tab-badge" role="status" aria-label={`${tab.badge} unread notifications`}>{tab.badge>9?'9+':tab.badge}</span>}</span><span>{tab.label}</span></Link>)}</nav>; }

// Run figures. variant "live" = giant distance then time and pace; "compact" = three equal columns (summary, detail).
export function RunStats({ time, distance, pace, variant = 'live' }) {
  return <dl className={`ui-run-stats${variant === 'compact' ? ' ui-run-stats--compact' : ''}`}><div><dt>Distance</dt><dd>{distance}</dd></div><div><dt>Time</dt><dd>{time}</dd></div><div><dt>Pace</dt><dd>{pace}</dd></div></dl>;
}
