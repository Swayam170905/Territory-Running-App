import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const url = new URL(env.VITE_API_URL || 'http://127.0.0.1:4000');
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error('VITE_API_URL must be an HTTP(S) origin without credentials or a path.');
  }
  return {
    build: { manifest: true },
    plugins: [react(), tailwindcss()],
    server: {
      host: '0.0.0.0',
      port: 5173,
      strictPort: true,
      proxy: {
        '/api': {
          target: url.origin,
          changeOrigin: true,
        },
        '/downloads': {
          target: url.origin,
          changeOrigin: true,
        },
      },
    },
    test: { environment: 'jsdom', setupFiles: ['./src/test-setup.js'] },
  };
});
