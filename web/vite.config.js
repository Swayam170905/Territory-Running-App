import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// VITE_* values are published in the bundle; a name like these almost certainly holds a secret.
const SECRET_LIKE_NAME = /SECRET|PASSWORD|PRIVATE|TOKEN|DATABASE/i;
const GOOGLE_CLIENT_ID = /^[\w-]+\.apps\.googleusercontent\.com$/;

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const leaked = Object.keys(env).filter((name) => SECRET_LIKE_NAME.test(name));
  if (leaked.length) throw new Error(`Refusing to build: ${leaked.join(', ')} would be published in the JavaScript bundle. VITE_ variables are public.`);
  const url = new URL(env.VITE_API_URL || 'http://localhost:4000');
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error('VITE_API_URL must be an HTTP(S) origin without credentials or a path.');
  }
  if (env.VITE_GOOGLE_CLIENT_ID && !GOOGLE_CLIENT_ID.test(env.VITE_GOOGLE_CLIENT_ID)) {
    throw new Error('VITE_GOOGLE_CLIENT_ID must look like <id>.apps.googleusercontent.com (or be empty).');
  }
  return { build: { manifest: true }, plugins: [react(), tailwindcss()], server: { host: '127.0.0.1', port: 5173, strictPort: true }, test: { environment: 'jsdom', setupFiles: ['./src/test-setup.js'] } };
});
