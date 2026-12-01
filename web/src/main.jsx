import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { getStoredTheme } from './hooks/useTheme.js';
import { purgeLegacySession } from './services/sessionStore.js';
import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow-condensed/latin-800.css';
import './styles.css';

// Matches the fragment Google appends when it sends the user back (#id_token=... or #error=...).
const GOOGLE_RESPONSE_FRAGMENT = /[#&](?:id_token|error)=/;

// Earlier builds kept access and refresh tokens in localStorage; delete them (tokens now live in memory only).
purgeLegacySession();
document.documentElement.setAttribute('data-theme', getStoredTheme());

const render = () => createRoot(document.getElementById('root')).render(<App />);
const { hash, pathname, search } = window.location;
if (GOOGLE_RESPONSE_FRAGMENT.test(hash)) {
  // Take the ID token out of the address bar at once, then verify state and sign in before the first render.
  window.history.replaceState(null, '', `${pathname}${search}`);
  import('./services/authService.js').then((auth) => auth.completeGoogleRedirect(hash)).finally(render);
} else {
  render();
}
