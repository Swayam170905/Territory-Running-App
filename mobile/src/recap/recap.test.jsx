import {render,screen,waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {it,expect,vi} from 'vitest';
import {MemoryRouter} from 'react-router';
import {AuthContext} from '../auth/context.jsx';
import {ApiError} from '../auth/errors.js';
import {session} from '../auth/test-helpers.js';
import {RecapPage} from './pages.jsx';
import {isEmptyRecap,periodLabel,recapModel,recapText} from './model.js';
import {drawRecapCard,renderRecapPng,CARD_W} from './card.js';
import {shareRecap} from './share.js';

const week={period:'week',from:'2026-11-21T00:00:00.000Z',to:'2026-11-28T00:00:00.000Z',runs:3,distanceM:12500,durationS:3750,activeDays:3,paceSecondsPerKm:300,hexesCaptured:14,hexesTouched:20,bestStreakDays:2,bestRun:{runId:'r1',startedAt:'2026-11-25T08:00:00.000Z',distanceM:6000,durationS:1800}};
const empty={...week,runs:0,distanceM:0,durationS:0,activeDays:0,paceSecondsPerKm:null,hexesCaptured:0,hexesTouched:0,bestStreakDays:0,bestRun:null};
function mount(handler){
  const request=vi.fn(async path=>{if(path.startsWith('/api/me/profile'))return {profile:{preferredUnits:'km'}};return handler(path);});
  const snap={status:'authenticated',user:session().user,message:''};
  render(<AuthContext.Provider value={{getSnapshot:()=>snap,subscribe:()=>()=>{},api:{request}}}><MemoryRouter><RecapPage/></MemoryRouter></AuthContext.Provider>);
  return {request,user:userEvent.setup()};
}
it('model derives hero, stats and period from real recap data',()=>{
  const m=recapModel(week,'km');
  expect(m.hero).toEqual({value:'14',label:'hexes captured'});
  expect(m.stats.map(s=>s.key)).toEqual(['time','distance','runs','days','streak','best']);
  expect(m.stats.find(s=>s.key==='best').value).toBe('6.00 km');
  expect(periodLabel({period:'year',from:'2026-01-01T00:00:00.000Z',to:'2027-01-01T00:00:00.000Z'})).toBe('2026');
  expect(recapText(week,'km')).toContain('14 hexes captured');
  expect(recapModel({...week,hexesCaptured:0},'mi').hero.label).toBe('mi run');
  expect(isEmptyRecap(empty)).toBe(true);expect(isEmptyRecap(week)).toBe(false);
});
it('shows the recap card and offers sharing',async()=>{
  vi.stubGlobal('navigator',{...globalThis.navigator,share:vi.fn()});
  mount(()=>week);
  expect(await screen.findByRole('figure',{name:/My week in territory/})).toBeVisible();
  expect(screen.getByText('hexes captured')).toBeVisible();
  expect(await screen.findByRole('button',{name:/Share recap/})).toBeEnabled();
  vi.unstubAllGlobals();
});
it('says so when sharing is unavailable',async()=>{
  mount(()=>week);
  expect(await screen.findByText('Sharing is not available on this device.')).toBeVisible();
});
it('empty state for a new user, with a way forward',async()=>{
  mount(()=>empty);
  expect(await screen.findByText('No runs in the last 7 days')).toBeVisible();
  expect(screen.getByRole('link',{name:'Start a run'})).toBeVisible();
  expect(screen.queryByRole('figure')).toBeNull();
});
it('error state retries, and the year period is requested',async()=>{
  let fail=true;
  const {request,user}=mount(path=>{if(fail){fail=false;throw new ApiError('NETWORK','Offline.',0);}return {...week,period:path.includes('year')?'year':'week'};});
  await user.click(await screen.findByRole('button',{name:'Try again'}));
  expect(await screen.findByRole('figure')).toBeVisible();
  await user.click(screen.getByRole('button',{name:'This year'}));
  await waitFor(()=>expect(request).toHaveBeenCalledWith('/api/me/stats/recap?period=year'));
});
it('draws the card with theme colours and exports a PNG',async()=>{
  const calls=[];const ctx=new Proxy({},{set(t,k,v){calls.push([k,v]);return true;},get:(t,k)=>k==='fillText'?(text)=>calls.push(['text',text]):()=>{}});
  drawRecapCard(ctx,recapModel(week,'km'),{'--bg':'#111','--surface-raised-2':'#222','--text':'#eee','--text-2':'#bbb','--text-3':'#888','--accent':'#6FB59A','--line':'#444'});
  const texts=calls.filter(c=>c[0]==='text').map(c=>c[1]);
  expect(texts).toEqual(expect.arrayContaining(['Territory','My week in territory','14','hexes captured','12.50 km']));
  expect(calls.some(c=>c[0]==='font'&&/Barlow Condensed/.test(c[1]))).toBe(true);
  const canvas={getContext:()=>ctx,toDataURL:()=>'data:image/png;base64,QUJD'};
  const doc={createElement:()=>canvas,fonts:{load:vi.fn(async()=>[])}};
  expect(await renderRecapPng(recapModel(week,'km'),{document:doc})).toBe('QUJD');expect(canvas.width).toBe(CARD_W);
  await expect(renderRecapPng(recapModel(week,'km'),{document:{...doc,createElement:()=>({getContext:()=>null})}})).rejects.toThrow('CANVAS_UNAVAILABLE');
});
it('android share writes the image to cache, shares it and always cleans up',async()=>{
  const files={mkdir:vi.fn(async()=>{}),writeFile:vi.fn(async()=>{}),getUri:vi.fn(async()=>({uri:'file:///c/r.png'})),deleteFile:vi.fn(async()=>{})};
  const share={share:vi.fn(async()=>{})};
  expect(await shareRecap({base64:'QUJD',text:'hi'},{platform:'android',files,share})).toBe(true);
  expect(share.share).toHaveBeenCalledWith(expect.objectContaining({files:['file:///c/r.png']}));expect(files.deleteFile).toHaveBeenCalled();
  share.share.mockRejectedValueOnce(new Error('Share canceled'));
  expect(await shareRecap({base64:'QUJD',text:'hi'},{platform:'android',files,share})).toBe(false);expect(files.deleteFile).toHaveBeenCalledTimes(2);
  share.share.mockRejectedValueOnce(new Error('boom'));
  await expect(shareRecap({base64:'QUJD',text:'hi'},{platform:'android',files,share})).rejects.toThrow('boom');expect(files.deleteFile).toHaveBeenCalledTimes(3);
  const nav={share:vi.fn(async()=>{}),canShare:()=>false};
  expect(await shareRecap({base64:'QUJD',text:'hi'},{platform:'web',nav})).toBe(true);expect(nav.share).toHaveBeenCalledWith(expect.objectContaining({text:'hi'}));
  await expect(shareRecap({base64:'QUJD',text:'hi'},{platform:'web',nav:{}})).rejects.toThrow('SHARE_UNAVAILABLE');
});
it('recap design pass: the card sits in the hero and Share is in the bottom action bar',async()=>{
  vi.stubGlobal('navigator',{...globalThis.navigator,share:vi.fn()});
  mount(()=>week);
  const figure=await screen.findByRole('figure',{name:/My week in territory/});
  expect(figure.closest('.ui-hero')).toContainElement(screen.getByRole('heading',{level:1,name:'Recap'}));
  expect((await screen.findByRole('button',{name:/Share recap/})).closest('.ui-action-bar')).toBeTruthy();
  vi.unstubAllGlobals();
});
