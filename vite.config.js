import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

// Frontend leży w katalogu client/, a wynik budowania trafia do dist/ (serwuje go Express).
export default defineConfig(({ mode }) => {
  // Port serwera API bierzemy z tego samego pliku .env, z którego korzysta backend.
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  const apiPort = env.API_PORT || env.PORT || 3000;
  const identityTarget = env.IDENTITY_URL ? new URL(env.IDENTITY_URL).origin : undefined;
  const proxy = {
    '/api': `http://localhost:${apiPort}`,
  };
  if (identityTarget) {
    proxy['/.netlify/identity'] = {
      target: identityTarget,
      changeOrigin: true,
    };
  }

  return {
    root: 'client',
    plugins: [react(), tailwindcss()],
    build: {
      outDir: '../dist',
      emptyOutDir: true,
    },
    server: {
      port: 5173,
      // W trybie deweloperskim żądania do API są przekazywane do serwera Express.
      proxy,
    },
  };
});
