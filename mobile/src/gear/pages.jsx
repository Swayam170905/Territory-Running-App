import { useState } from 'react';
import { useAuth } from '../auth/context.jsx';
import { ActionBar, Banner, Button, Dialog, EmptyState, ErrorState, Hero, HeroFigure, Icon, ListRow, Progress, Section, Sheet, Skeleton, TextField, splitUnit, useToast } from '../ui/index.jsx';
import { useUnits } from '../stats/pages.jsx';
import { errText, useOnline } from '../social/shared.js';
import { gearDistance, parseDistance, percent, sortGear, toInput, unitName, wear, wearText } from './format.js';
import { useGear } from './use-gear.js';
import './gear.css';

function GearForm({ units, gear, onSave, onClose, busy, error }) {
  const [name, setName] = useState(gear?.name || ''), [brand, setBrand] = useState(gear?.brand || ''), [start, setStart] = useState(toInput(gear?.startDistanceM, units)), [limit, setLimit] = useState(toInput(gear?.retireAtM, units));
  const [errors, setErrors] = useState({});
  const submit = event => {
    event.preventDefault();
    const next = {}, s = parseDistance(start, units), l = parseDistance(limit, units, { min: 1 });
    if (!name.trim()) next.name = 'Give these shoes a name.';
    if (s.error) next.start = s.error;
    if (l.error) next.limit = l.error;
    setErrors(next);
    if (Object.keys(next).length) return;
    onSave({ name: name.trim(), brand: brand.trim() || null, startDistanceM: s.value ?? 0, retireAtM: l.value });
  };
  const u = unitName(units);
  return <form className="gear-form" onSubmit={submit} noValidate>
    <TextField label="Name" value={name} maxLength={60} autoComplete="off" error={errors.name} placeholder="Pegasus 41" onChange={e => setName(e.target.value)} data-autofocus/>
    <TextField label="Brand (optional)" value={brand} maxLength={40} autoComplete="off" onChange={e => setBrand(e.target.value)}/>
    <TextField label={`Distance already run (${u})`} inputMode="decimal" autoComplete="off" value={start} error={errors.start} help="Leave empty for a new pair." onChange={e => setStart(e.target.value)}/>
    <TextField label={`Retire after (${u})`} inputMode="decimal" autoComplete="off" value={limit} error={errors.limit} help="Most shoes last 500 to 800 km (300 to 500 mi). Optional." onChange={e => setLimit(e.target.value)}/>
    {error && <Banner tone="error">{error}</Banner>}
    <div className="gear-form-actions"><Button type="submit" loading={busy}>{gear ? 'Save changes' : 'Add shoes'}</Button><Button variant="ghost" onClick={onClose}>Cancel</Button></div>
  </form>;
}

export function WearBar({ gear }) {
  if (!gear.retireAtM) return null;
  const w = wear(gear), p = percent(gear);
  return <Progress className="gear-bar" tone={w === 'over' ? 'danger' : w === 'soon' ? 'warn' : 'accent'} value={p} label={`${gear.name} mileage`} valueText={`${p} percent of its limit`}/>;
}

function GearCard({ gear, units, onOpen }) {
  const w = wear(gear), retired = !!gear.retiredAt;
  return <li className={`ui-card gear-card${retired ? ' is-retired' : ''}`}>
    <button type="button" className="gear-card-main" onClick={() => onOpen(gear)} aria-label={`${gear.name}${retired ? ', retired' : ''}. ${wearText(gear, units)} Open options`}>
      <span className="gear-card-title"><strong>{gear.name}</strong>{gear.brand && <span className="small">{gear.brand}</span>}
        {retired && <span className="gear-tag small">Retired</span>}{!retired && gear.isDefault && <span className="gear-tag small">Used on new runs</span>}</span>
      <WearBar gear={gear}/>
      <span className="small gear-card-text">{wearText(gear, units)}</span>
      {!retired && w !== 'ok' && w !== 'none' && <span className={`gear-warn small is-${w}`}><Icon name="warning"/>{w === 'over' ? 'Limit reached. Consider retiring them.' : 'Getting close to the limit.'}</span>}
    </button>
  </li>;
}

export function GearPage() {
  const { auth } = useAuth(), show = useToast(), online = useOnline(), units = useUnits(), data = useGear();
  const { items, setItems } = data;
  const [sheet, setSheet] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState(''), [confirm, setConfirm] = useState(null), [pick, setPick] = useState(null);
  const active = (items || []).filter(g => !g.retiredAt), retired = (items || []).filter(g => g.retiredAt);
  const replace = g => setItems(old => sortGear((old || []).map(x => (x.id === g.id ? g : x))));
  const refresh = () => data.reload();

  async function save(body) {
    setBusy(true); setError('');
    try {
      if (sheet.gear) { const r = await auth.api.request(`/api/me/gear/${sheet.gear.id}`, { method: 'PATCH', body }); replace(r.gear); show?.('Shoes updated.'); }
      else { const r = await auth.api.request('/api/me/gear', { method: 'POST', body }); setItems(old => sortGear([r.gear, ...(old || [])])); show?.('Shoes added.'); }
      setSheet(null);
      refresh();
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }
  async function act(gear, action) {
    setPick(null); setConfirm(null);
    try {
      if (action === 'delete') { await auth.api.request(`/api/me/gear/${gear.id}`, { method: 'DELETE' }); setItems(old => (old || []).filter(g => g.id !== gear.id)); show?.('Shoes deleted. Your runs are kept.'); }
      else { const r = await auth.api.request(`/api/me/gear/${gear.id}/${action}`, { method: 'POST', body: {} }); replace(r.gear); show?.(action === 'retire' ? 'Shoes retired.' : 'Shoes restored.'); }
      refresh();
    } catch (e) {
      if (e?.code === 'NOT_FOUND' && action === 'delete') { setItems(old => (old || []).filter(g => g.id !== gear.id)); return; }
      show?.(`That did not work. ${errText(e)}`);
    }
  }
  const add = () => { setError(''); setSheet({}); };
  const lead = active.find(g => g.isDefault) || active[0], [leadValue, leadUnit] = lead ? splitUnit(gearDistance(lead.distanceM, units)) : [];
  return <><section className="gear-page">
    <Hero title="Gear" tone="accent" large={!lead} value={leadValue} unit={leadUnit} label={lead ? `on ${lead.name}` : undefined}/>
    {!online && <Banner tone="offline">You are offline. You can look at your gear, but not change it.</Banner>}
    {!items && data.phase === 'loading' && <Skeleton shape="row" lines={3} label="Loading gear…"/>}
    {!items && data.phase === 'error' && <ErrorState onRetry={data.reload}>{data.error}</ErrorState>}
    {items && items.length === 0 && <EmptyState art="gear" title="Track your shoe mileage">Running shoes wear out after a few hundred kilometres, often before they look old. Add a pair and we count the distance of every run you tag with it, then warn you before they give up on your knees.</EmptyState>}
    {active.length > 0 && <Section plain title="In use"><ul className="gear-list" aria-label="Shoes in use">{active.map(g => <GearCard key={g.id} gear={g} units={units} onOpen={setPick}/>)}</ul>
      <p className="small gear-note">Mileage counts valid runs only. New runs use your most recent pair; change it on any run with Edit run.</p></Section>}
    {retired.length > 0 && <Section plain title="Retired"><ul className="gear-list" aria-label="Retired shoes">{retired.map(g => <GearCard key={g.id} gear={g} units={units} onOpen={setPick}/>)}</ul></Section>}
    {sheet && <Sheet title={sheet.gear ? 'Edit shoes' : 'Add shoes'} onClose={() => setSheet(null)}><GearForm units={units} gear={sheet.gear} busy={busy} error={error} onSave={save} onClose={() => setSheet(null)}/></Sheet>}
    {pick && <Sheet title={pick.name} onClose={() => setPick(null)}>
      <GearItemFigure gear={pick} units={units}/>
      <ListRow label="Edit details" icon="settings" disabled={!online} onClick={() => { setError(''); setSheet({ gear: pick }); setPick(null); }}/>
      {pick.retiredAt ? <ListRow label="Restore to use again" icon="run" disabled={!online} onClick={() => act(pick, 'restore')}/>
        : <ListRow label="Retire these shoes" subtitle="Keeps their history, stops using them on new runs" icon="check" disabled={!online} onClick={() => act(pick, 'retire')}/>}
      <ListRow label="Delete" subtitle="Your runs are kept" icon="close" disabled={!online} onClick={() => { setConfirm(pick); setPick(null); }}/>
    </Sheet>}
    {confirm && <Dialog title="Delete these shoes?" onClose={() => setConfirm(null)}><p>{confirm.name} and its mileage are removed. Your runs stay in your history, just without shoes.</p>
      <div className="gear-form-actions"><Button variant="danger" onClick={() => act(confirm, 'delete')}>Delete shoes</Button><Button variant="ghost" onClick={() => setConfirm(null)}>Keep shoes</Button></div></Dialog>}
  </section>
  {items && <ActionBar note={!online ? 'Connect to add or change shoes.' : undefined}><Button disabled={!online} onClick={add}><Icon name="run"/>{items.length ? 'Add shoes' : 'Add your first shoes'}</Button></ActionBar>}</>;
}
// Gear item: the pair's distance is the hero figure of its sheet, with the wear bar under it.
function GearItemFigure({ gear, units }) {
  const [value, unit] = splitUnit(gearDistance(gear.distanceM, units));
  return <div className="gear-item-hero"><HeroFigure value={value} unit={unit} label={wearText(gear, units)}/><WearBar gear={gear}/></div>;
}
export { gearDistance };
