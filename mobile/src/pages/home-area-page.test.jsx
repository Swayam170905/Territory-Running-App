import {render,screen,waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {MemoryRouter} from 'react-router';
import {vi,it,expect} from 'vitest';
import {AuthContext} from '../auth/context.jsx';
import {ApiError} from '../auth/errors.js';
import {HomeAreaPage,currentFix} from './home-area-page.jsx';

const base={profileVisibility:'PRIVATE',appearOnLeaderboards:false,shareRouteShapes:false,homeSet:false,hideRadiusM:200};
function setup(initial,{geo,patch}={}) {
  let current={...base,...initial};
  const request=vi.fn(async(url,o)=>{
    if(o?.method==='PATCH'){if(patch)return patch(o.body);const b=o.body;if(b.homeLat===null)current={...current,homeSet:false};else if(b.homeLat!==undefined)current={...current,homeSet:true};if(b.hideRadiusM)current={...current,hideRadiusM:b.hideRadiusM};return {privacy:current};}
    return {privacy:current};
  });
  const state={status:'authenticated',user:{id:'me',emailVerified:true}};
  const auth={getSnapshot:()=>state,subscribe:()=>()=>{},api:{request}};
  render(<AuthContext.Provider value={auth}><MemoryRouter><HomeAreaPage geolocation={geo}/></MemoryRouter></AuthContext.Provider>);
  return {request,user:userEvent.setup()};
}
const geoOk=()=>({getCurrentPosition:vi.fn(ok=>ok({coords:{latitude:12.9716,longitude:77.5946}}))});
const geoFail=code=>({getCurrentPosition:vi.fn((_ok,bad)=>bad({code}))});

it('shows off state, uses one GPS fix with the chosen radius, then shows on state without coordinates',async()=>{
  const geo=geoOk(),{request,user}=setup({},{geo});
  expect(await screen.findByText('Home area is off')).toBeInTheDocument();
  await user.click(screen.getByRole('radio',{name:'500 m'}));
  await user.click(screen.getByRole('button',{name:'Use my current location'}));
  expect(await screen.findByText(/Home area saved/)).toBeInTheDocument();
  expect(geo.getCurrentPosition).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith('/api/me/privacy',{method:'PATCH',body:{hideRadiusM:500,homeLat:12.9716,homeLng:77.5946}});
  expect(screen.getByText('Home area is on (500 m)')).toBeInTheDocument();
  expect(document.body.textContent).not.toMatch(/12\.97|77\.59/);
});
it('when set, changes radius alone and clears with null coordinates',async()=>{
  const {request,user}=setup({homeSet:true,hideRadiusM:200},{geo:geoOk()});
  expect(await screen.findByText('Home area is on (200 m)')).toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Save radius'})).toBeNull();
  await user.click(screen.getByRole('radio',{name:'1 km'}));await user.click(screen.getByRole('button',{name:'Save radius'}));
  await screen.findByText('Radius saved.');expect(request).toHaveBeenCalledWith('/api/me/privacy',{method:'PATCH',body:{hideRadiusM:1000}});
  await user.click(screen.getByRole('button',{name:'Clear home area'}));
  await screen.findByText(/Home area cleared/);expect(request).toHaveBeenLastCalledWith('/api/me/privacy',{method:'PATCH',body:{homeLat:null,homeLng:null}});
  expect(screen.getByText('Home area is off')).toBeInTheDocument();expect(screen.queryByRole('button',{name:'Clear home area'})).toBeNull();
});
it.each([[1,/permission is off/],[2,/could not find/],[3,/too long/]])('GPS error %s is explained and nothing is sent',async(code,text)=>{
  const {request,user}=setup({},{geo:geoFail(code)});
  await user.click(await screen.findByRole('button',{name:'Use my current location'}));
  expect(await screen.findByRole('alert')).toHaveTextContent(text);
  expect(request.mock.calls.filter(([,o])=>o?.method==='PATCH')).toHaveLength(0);
});
it('reports unsupported geolocation, offline save failure, and offline load with retry',async()=>{
  const a=setup({},{geo:undefined});
  await a.user.click(await screen.findByRole('button',{name:'Use my current location'}));
  expect(await screen.findByRole('alert')).toHaveTextContent('cannot share its location');
});
it('keeps the screen usable when saving fails offline',async()=>{
  const {user}=setup({},{geo:geoOk(),patch:async()=>{throw new ApiError('NETWORK_UNAVAILABLE','Cannot reach the server.');}});
  await user.click(await screen.findByRole('button',{name:'Use my current location'}));
  expect(await screen.findByRole('alert')).toHaveTextContent(/Cannot reach/);
  expect(screen.getByText('Home area is off')).toBeInTheDocument();
});
it('shows an error with retry when privacy cannot load',async()=>{
  const state={status:'authenticated',user:{id:'me'}};let fail=true;
  const request=vi.fn(async()=>{if(fail)throw new ApiError('NETWORK_UNAVAILABLE','Cannot reach the server.');return {privacy:base};});
  render(<AuthContext.Provider value={{getSnapshot:()=>state,subscribe:()=>()=>{},api:{request}}}><MemoryRouter><HomeAreaPage geolocation={geoOk()}/></MemoryRouter></AuthContext.Provider>);
  expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach');fail=false;
  await userEvent.click(screen.getByRole('button',{name:'Try again'}));await screen.findByText('Home area is off');
});
it('currentFix asks for a fresh fix without caching',async()=>{
  const geo=geoOk();expect(await currentFix(geo)).toEqual({lat:12.9716,lng:77.5946});
  expect(geo.getCurrentPosition.mock.calls[0][2]).toMatchObject({maximumAge:0,enableHighAccuracy:true});
  await waitFor(()=>expect(true).toBe(true));
});
