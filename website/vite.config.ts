import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * NityaAyu Healthcare Website — Vite Configuration
 *
 * 1. Verified from backend/src/config/env.ts (line 108) and backend/.env.example (line 7):
 *    The Express backend listens on PORT=4000 by default in local development.
 * 2. F-01 Fix: changeOrigin is set to false so that proxied requests preserve the browser's
 *    Host header (localhost:5173), matching the Origin/Referer header in the backend's
 *    verifySameOriginHeader() check during post-refresh cookie-authenticated mutations.
 * 3. Bundle Optimization: Splits React runtime into a cacheable vendor-react chunk.
 */
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  const backendProxyTarget = env.VITE_BACKEND_PROXY_TARGET || 'http://localhost:4000';

  return {
    plugins: [react()],
    server: {
      port: 5173,
      strictPort: true,
      proxy: {
        '/api/v1': {
          target: backendProxyTarget,
          changeOrigin: false,
          secure: false,
        },
        '/admin': {
          target: backendProxyTarget,
          changeOrigin: false,
          secure: false,
        },
      },
    },
    preview: {
      port: 4173,
      strictPort: true,
    },
    build: {
      outDir: 'dist',
      sourcemap: false,
      target: 'es2022',
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/react') || id.includes('node_modules/react-dom') || id.includes('node_modules/scheduler')) {
              return 'vendor-react';
            }
            return undefined;
          },
        },
      },
    },
  };
});
