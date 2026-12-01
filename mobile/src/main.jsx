import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router';
import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import { App } from './App.jsx';
import { AuthContext } from './auth/context.jsx';
import { createAuthController } from './auth/controller.js';
import { createGoogleAdapter } from './auth/google-adapter.js';
import { createPendingJournal, createPendingWork } from './auth/pending-work.js';
import { platformStorage } from './auth/platform-storage.js';
import { exportShare } from './profile/export-share.js';
import './styles.css';
import { watchPlatform, syncSystemBars } from './platform/android.js';
import { applyTheme, watchTheme } from './platform/theme.js';
import {createRunAdapter,createNativeFetch} from './runs/native-adapter.js';
import {createRecordingController} from './runs/controller.js';
import {RunContext} from './runs/context.jsx';
import {RunLiveEffects} from './runs/live-effects.jsx';

// index.html already set data-theme; re-apply and follow phone changes while the choice is System.
applyTheme(); watchTheme(syncSystemBars);
// The native keyboard/system bars own window resizing; CSS only consumes insets.
watchPlatform().catch(() => { /* Native defaults remain usable if a listener fails. */ });

const storage = platformStorage();
const pending = createPendingWork(createPendingJournal(storage));
export const auth = createAuthController({ origin: import.meta.env.VITE_API_URL || 'http://localhost:4000',
  storage, pending, fetchImpl:createNativeFetch(), google: createGoogleAdapter(), clearCaches:async()=>{await exportShare.cleanup();if(globalThis.caches)for(const key of await caches.keys())await caches.delete(key);} });
const recorder=createRecordingController({api:auth.api,native:createRunAdapter(),getAuth:auth.getSnapshot,keepCopy:data=>exportShare.send(data)});
pending.register('run-recorder',recorder.source);
// Celebration sounds stay silent while a run records (feedback-prefs.js).
setRunActiveProbe(()=>['ACTIVE','PAUSED'].includes(recorder.getSnapshot().state));
exportShare.cleanup().catch(()=>{ /* Export screen reports and retries cleanup before sharing. */ });
const downloadUrl = import.meta.env.VITE_DOWNLOAD_URL || 'http://localhost:5173/#download';

// Initialize push notifications service with auth controller
import { setAuthController } from './notifications/service.js';
import { setRunActiveProbe } from './ui/feedback-prefs.js';
setAuthController(auth);

// Only render in browser (not in tests)
if (typeof document !== 'undefined' && document.getElementById('root')) {
  createRoot(document.getElementById('root')).render(<AuthContext.Provider value={auth}>
    <RunContext.Provider value={recorder}><RunLiveEffects/><HashRouter><App downloadUrl={downloadUrl} /></HashRouter></RunContext.Provider>
  </AuthContext.Provider>);
}
