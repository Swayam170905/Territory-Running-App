import { existsSync, readFileSync } from 'node:fs';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

const version = JSON.parse(readFileSync(new URL('./app-version.json', import.meta.url), 'utf8'));
if (!Number.isInteger(version.versionCode) || version.versionCode < 1 || version.versionCode > 2100000000 || !/^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/.test(version.versionName) || version.versionName.length > 20) {
  throw new Error('app-version.json needs a valid versionName and positive Android versionCode.');
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const api = new URL(env.VITE_API_URL || 'http://localhost:4000');
  if (!['http:', 'https:'].includes(api.protocol) || api.username || api.password || api.search || api.hash || api.pathname !== '/') {
    throw new Error('VITE_API_URL must be an HTTP(S) origin without credentials or a path.');
  }
  // Release builds must talk to the API over HTTPS only (cleartext is for debug builds).
  if (process.env.TERRITORY_RELEASE_BUILD === 'true' && (api.protocol !== 'https:' || ['localhost', '127.0.0.1', '10.0.2.2'].includes(api.hostname))) {
    throw new Error('Release builds require VITE_API_URL to be a public HTTPS origin.');
  }
  // Push exists only when the owner's Firebase file is present (android/app/build.gradle applies the Google
  // services plugin on the same condition). VITE_PUSH_ENABLED=false forces it off; it can never force it on.
  const pushConfigured = existsSync(new URL('./android/app/google-services.json', import.meta.url)) && process.env.VITE_PUSH_ENABLED !== 'false' && env.VITE_PUSH_ENABLED !== 'false';
  return { plugins: [react(), { name: 'bundle-third-party-notices', generateBundle() {
      const notices = ['./THIRD_PARTY_NOTICES.md', './src/assets/google/THIRD_PARTY_NOTICES.md']
        .map(file => readFileSync(new URL(file, import.meta.url), 'utf8')).join('\n\n');
      this.emitFile({ type: 'asset', fileName: 'THIRD_PARTY_NOTICES.txt', source: notices });
    } }], define: { __PUSH_CONFIGURED__: JSON.stringify(pushConfigured), __RUN_DEBUG__:JSON.stringify(process.env.TERRITORY_DEBUG_BUILD==='true'), __APP_VERSION__: JSON.stringify(version.versionName), __APP_VERSION_CODE__: JSON.stringify(version.versionCode) },
    test: { environment: 'jsdom', setupFiles: ['./src/test-setup.js'] } };
});
