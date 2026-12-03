import { apiOrigin } from '../hooks/useRelease.js';
import { Arrow } from './Icons.jsx';

export default function DownloadControl({ state, retry, device, compact = false, text = false, buttonStyle }) {
  const buttonClass = `button${compact ? ' download-compact' : ''}`;
  if (state.kind === 'error') return <button className={text ? 'text-download' : `${buttonClass} button-outline`} style={buttonStyle} onClick={retry} aria-label="Retry release download">Retry{!text && <Arrow />}</button>;
  if (device === 'ios') return <span className={`availability${compact ? ' download-compact' : text ? ' text-availability' : ''}`} style={buttonStyle}>Android only for now</span>;
  if (state.kind === 'release') return <a className={text ? 'text-download' : `${buttonClass} button-primary`} style={buttonStyle} href={`${apiOrigin}${state.release.apkUrl}`} download>
    {compact ? 'Download' : 'Download APK'}{!text && <Arrow />}
  </a>;
  return <button className={text ? 'text-download' : `${buttonClass} button-outline`} style={buttonStyle} disabled data-loading={state.kind === 'loading'}>{state.kind === 'loading' ? compact ? 'Loading…' : 'Checking release…' : 'Coming soon'}</button>;
}
