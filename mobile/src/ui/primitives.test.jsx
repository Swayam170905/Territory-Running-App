import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { ActionBar, Button, Card, Chip, Dialog, EmptyState, Hero, HeroFigure, Progress, SegmentedControl, Sheet, Stat, StatRow, Tab, TabPanel, Tabs, closeTopOverlay, splitUnit } from './index.jsx';

// Snapshots pin each shared primitive's markup and states (class names, roles, labels).
// The visual look itself is checked by the contrast and palette scripts.
const html = ui => render(<MemoryRouter>{ui}</MemoryRouter>).container.innerHTML;
let vibrate;
beforeEach(() => { vibrate = vi.fn(() => true); Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true }); });
afterEach(() => { delete navigator.vibrate; });

describe('Button', () => {
  it('snapshots every variant and state', () => {
    expect(html(<>
      <Button>Start run</Button><Button variant="secondary">Later</Button><Button variant="ghost">Skip</Button><Button variant="danger">Delete</Button>
      <Button size="sm" block>Small block</Button><Button loading>Saving</Button><Button disabled reason="Connect to save.">Save</Button><Button to="/run">Link</Button>
    </>)).toMatchSnapshot();
  });
  it('maps the old variant names onto the new ones', () => {
    render(<><Button variant="destructive">Old danger</Button><Button variant="quiet">Old ghost</Button></>);
    expect(screen.getByRole('button', { name: 'Old danger' })).toHaveClass('ui-button--danger');
    expect(screen.getByRole('button', { name: 'Old ghost' })).toHaveClass('ui-button--ghost');
  });
  it('gives a light haptic on primary only, for buttons and links', async () => {
    const user = userEvent.setup(), click = vi.fn();
    render(<MemoryRouter><Button onClick={click}>Go</Button><Button variant="secondary">Other</Button><Button variant="danger">Remove</Button><Button to="/run">Start run</Button></MemoryRouter>);
    await user.click(screen.getByRole('button', { name: 'Go' })); expect(click).toHaveBeenCalledOnce(); expect(vibrate).toHaveBeenLastCalledWith(8);
    vibrate.mockClear();
    await user.click(screen.getByRole('button', { name: 'Other' })); await user.click(screen.getByRole('button', { name: 'Remove' }));
    expect(vibrate).not.toHaveBeenCalled();
    await user.click(screen.getByRole('link', { name: 'Start run' })); expect(vibrate).toHaveBeenCalledWith(8);
  });
  it('a disabled button explains why and loading keeps it from repeating', () => {
    render(<><Button disabled reason="Connect to save.">Save</Button><Button loading>Busy</Button></>);
    expect(screen.getByRole('button', { name: 'Save' })).toHaveAccessibleDescription('Connect to save.');
    expect(screen.getByRole('button', { name: 'Busy' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Busy' })).toHaveAttribute('aria-busy', 'true');
  });
});

describe('Card, Chip, SegmentedControl, Tabs', () => {
  it('snapshots card elevations and the tappable card', () => {
    expect(html(<><Card>Raised</Card><Card elevation="raised-2">Higher</Card><Card elevation="flat">Flat</Card><Card onClick={() => {}}>Tap</Card><Card to="/x">Link</Card></>)).toMatchSnapshot();
  });
  it('snapshots chip and segmented states', () => {
    expect(html(<><Chip>Off</Chip><Chip selected>On</Chip><Chip disabled>Disabled</Chip>
      <SegmentedControl label="Period" options={['Week', { value: 'm', label: 'Month' }]} value="Week" onChange={() => {}}/></>)).toMatchSnapshot();
  });
  it('segmented changes once and reports the pressed option', async () => {
    const user = userEvent.setup(), change = vi.fn();
    render(<SegmentedControl label="Theme" options={['System', 'Light']} value="System" onChange={change}/>);
    await user.click(screen.getByRole('button', { name: 'System' })); expect(change).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Light' })); expect(change).toHaveBeenCalledWith('Light');
    expect(screen.getByRole('group', { name: 'Theme' })).toBeVisible();
  });
  it('tabs are a real tablist: one tab in the tab order, arrows/Home/End move and select', async () => {
    const user = userEvent.setup(), change = vi.fn();
    const { container } = render(<><Tabs id="t" label="Sections" tabs={['Stats', { value: 'rec', label: 'Records' }, 'Badges']} value="Stats" onChange={change}/><TabPanel id="t" value="Stats">Panel</TabPanel></>);
    expect(container.innerHTML).toMatchSnapshot();
    const [stats, records, badges] = screen.getAllByRole('tab');
    expect(stats).toHaveAttribute('aria-selected', 'true'); expect(stats).toHaveAttribute('tabindex', '0'); expect(records).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('tabpanel', { name: 'Stats' })).toHaveTextContent('Panel');
    stats.focus(); await user.keyboard('{ArrowRight}'); expect(change).toHaveBeenLastCalledWith('rec'); expect(records).toHaveFocus();
    await user.keyboard('{End}'); expect(change).toHaveBeenLastCalledWith('Badges'); expect(badges).toHaveFocus();
    await user.keyboard('{ArrowRight}'); expect(stats).toHaveFocus();
    change.mockClear(); await user.click(stats); expect(change).not.toHaveBeenCalled();
  });
  it('a single Tab is a 48 px role=tab button', () => {
    render(<Tab selected>One</Tab>);
    expect(screen.getByRole('tab', { name: 'One' })).toHaveClass('ui-tab');
  });
});

describe('Hero, Stat, EmptyState', () => {
  it('snapshots title-only, figure and tone variants', () => {
    expect(html(<>
      <Hero title="Gear"/>
      <Hero title="Stats" large={false}/>
      <Hero title="Run saved" tone="accent" value="+12" unit="hexes" label="Won on this run"/>
      <Hero title="Records" tone="ember" eyebrow="All time" value="21.1" unit="km" label="Longest run" lead="Since you started"/>
    </>)).toMatchSnapshot();
  });
  it('renders exactly one h1 and reads the figure as value, unit, label', () => {
    render(<Hero title="Team territory" tone="accent" value={57} unit="hexes" label="this season" aside={<button type="button">Bell</button>}/>);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(document.querySelector('.ui-hero-figure')).toHaveTextContent('57 hexes');
    expect(document.querySelector('.ui-hero')).toHaveClass('ui-hero--accent');
    expect(screen.getByRole('button', { name: 'Bell' })).toBeVisible();
  });
  it('a title with no figure is the large display size unless told otherwise', () => {
    const { container } = render(<><Hero title="A"/><Hero title="B" large={false}/><Hero title="C">child</Hero></>);
    const [a, b, c] = container.querySelectorAll('.ui-hero');
    expect(a).toHaveClass('ui-hero--title-only'); expect(b).not.toHaveClass('ui-hero--title-only'); expect(c).not.toHaveClass('ui-hero--title-only');
  });
  it('HeroFigure counts up to the final value (accessible text is final)', () => {
    render(<HeroFigure value={42} count label="Hexes held"/>);
    expect(screen.getByText('42', { selector: '.sr-only' })).toBeTruthy();
  });
  it('snapshots Stat and StatRow and EmptyState', () => {
    expect(html(<><StatRow label="This week"><Stat value="+3" label="Gained"/><Stat value="12.4" unit="km" label="Distance" tone="accent" size="lg"/></StatRow>
      <EmptyState title="Nothing yet" action={<Button variant="secondary">Do it</Button>}>Why it is empty.</EmptyState><EmptyState compact>Inline empty.</EmptyState></>)).toMatchSnapshot();
    expect(screen.getByRole('group', { name: 'This week' })).toHaveTextContent('12.4 km');
  });
  it('splitUnit separates the number from its unit', () => {
    expect(splitUnit('12.40 km')).toEqual(['12.40', 'km']); expect(splitUnit('5:32 /km')).toEqual(['5:32', '/km']); expect(splitUnit('7')).toEqual(['7', '']); expect(splitUnit(null)).toEqual(['', '']);
  });
});

describe('Progress', () => {
  it('snapshots bar and ring in each tone', () => {
    expect(html(<><Progress value={25} label="Bar"/><Progress value={80} tone="warn" label="Warn"/><Progress value={100} tone="danger" label="Over"/>
      <Progress variant="ring" value={3} max={4} size={56} tone="ember" label="Ring">75<small>%</small></Progress></>)).toMatchSnapshot();
  });
  it('clamps to 0–100, survives bad input and exposes progressbar values', () => {
    render(<><Progress value={150} label="High"/><Progress value={-5} label="Low"/><Progress value={Number.NaN} label="Bad"/><Progress value={1} max={0} label="Zero max"/><Progress value={2} max={4} valueText="2 of 4" label="Half"/></>);
    expect(screen.getByRole('progressbar', { name: 'High' })).toHaveAttribute('aria-valuenow', '100');
    expect(screen.getByRole('progressbar', { name: 'Low' })).toHaveAttribute('aria-valuenow', '0');
    expect(screen.getByRole('progressbar', { name: 'Bad' })).toHaveAttribute('aria-valuenow', '0');
    expect(screen.getByRole('progressbar', { name: 'Zero max' })).toHaveAttribute('aria-valuenow', '0');
    expect(screen.getByRole('progressbar', { name: 'Half' })).toHaveAttribute('aria-valuetext', '2 of 4');
    expect(screen.getByRole('progressbar', { name: 'Half' }).firstChild.style.transform).toBe('scaleX(0.5)');
  });
});

describe('ActionBar', () => {
  it('snapshots the bar with a note, and a node note', () => {
    expect(html(<><ActionBar note="Unsaved changes"><Button>Save</Button></ActionBar><ActionBar note={<p>Error</p>}><Button variant="secondary">A</Button><Button>B</Button></ActionBar></>)).toMatchSnapshot();
    expect(screen.getByRole('status')).toHaveTextContent('Unsaved changes');
  });
});

describe('Dialog and Sheet', () => {
  it('snapshots the open sheet and dialog', () => {
    const { baseElement, unmount } = render(<Sheet title="Pick" onClose={() => {}}><p>Body</p></Sheet>);
    expect(baseElement.querySelector('.ui-scrim').outerHTML).toMatchSnapshot(); unmount();
    const dialog = render(<Dialog title="Delete?" onClose={() => {}}><Button variant="danger">Delete</Button></Dialog>);
    expect(dialog.baseElement.querySelector('.ui-scrim').outerHTML).toMatchSnapshot(); dialog.unmount();
  });
  it.each([['Dialog', Dialog], ['Sheet', Sheet]])('%s always shows a Close button and closes by it, Escape, system back and the backdrop', async (_, Overlay) => {
    const user = userEvent.setup(), close = vi.fn();
    const { baseElement } = render(<Overlay title="Confirm" onClose={close}><p>Body</p></Overlay>);
    const closeButton = screen.getByRole('button', { name: 'Close' });
    expect(closeButton).toBeVisible(); expect(screen.getByRole('dialog', { name: 'Confirm' })).toHaveAttribute('aria-modal', 'true');
    await user.click(closeButton); expect(close).toHaveBeenCalledTimes(1);
    await user.keyboard('{Escape}'); expect(close).toHaveBeenCalledTimes(2);
    act(() => { expect(closeTopOverlay()).toBe(true); }); expect(close).toHaveBeenCalledTimes(3);
    fireEvent.click(baseElement.querySelector('.ui-scrim')); expect(close).toHaveBeenCalledTimes(4);
    fireEvent.click(screen.getByText('Body')); expect(close).toHaveBeenCalledTimes(4);
  });
});
