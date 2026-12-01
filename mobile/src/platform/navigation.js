import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

export const ROOT_ROUTES = new Set(['/', '/welcome', '/home', '/workout', '/community', '/you', '/settings']);
export function parentRoute(path) {
  if(path==='/map'||path==='/notifications'||path==='/goals')return '/home';
  if(path==='/stats'||path==='/recap')return '/workout';
  if(path==='/you/gear')return '/you';
  if(path.startsWith('/runners/'))return '/community';
  if(path==='/you/privacy/blocked'||path==='/you/privacy/home')return '/you/privacy';
  if(path==='/run')return '/workout';
  if(path.startsWith('/run/'))return path==='/run/history'?'/run':path==='/run/summary'?'/run':'/run/history';
  if (path.startsWith('/challenges/') || path === '/community/requests') return '/community';
  if (path === '/you/privacy') return '/you';
  if (path === '/you/consent') return '/you/privacy';
  if (path.startsWith('/settings/')) return '/settings';
  if (path === '/forgot' || path === '/reset') return '/login';
  return '/';
}
export async function watchBack({ onBack, platform = Capacitor.getPlatform(), plugin = App }) {
  if (platform !== 'android') return () => {};
  const handle = await plugin.addListener('backButton', onBack);
  return () => handle.remove();
}
export const exitApp = () => App.exitApp();
