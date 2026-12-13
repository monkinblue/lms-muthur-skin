import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const lmsTarget = process.env.LMS_URL || 'http://localhost:9000';

const proxyRoutes = ['/jsonrpc.js', '/music', '/imageproxy', '/plugins', '/status'];

const lmsProxy = {
  ...Object.fromEntries(
    proxyRoutes.map((route) => [
      route,
      {
        target: lmsTarget,
        changeOrigin: true,
      },
    ]),
  ),
  '/html': {
    target: lmsTarget,
    changeOrigin: true,
    // Keep Vite-built static bundles under dist/html/assets/* served locally instead of proxying to LMS
    bypass(req: { url?: string }) {
      if (req.url && /(?:^|\/)html\/assets\//.test(req.url)) {
        return req.url;
      }
      return undefined;
    },
  },
};

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  server: {
    port: 5174,
    strictPort: false,
    proxy: lmsProxy,
  },
  preview: {
    proxy: lmsProxy,
  },
  build: {
    outDir: 'dist',
    assetsDir: 'html/assets',
    emptyOutDir: true,
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks(id) {
          const norm = id.replace(/\\/g, '/');
          if (
            norm.includes('node_modules/react/') ||
            norm.includes('node_modules/react-dom/') ||
            norm.includes('node_modules/scheduler/')
          ) {
            return 'react';
          }
          if (norm.includes('node_modules/lucide-react/')) {
            return 'icons';
          }
          return undefined;
        },
      },
    },
  },
});
