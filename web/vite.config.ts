import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const webDir = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(webDir, '..');

const GA_MEASUREMENT_ID = 'G-FWZN3WT7WH';
const CLARITY_PROJECT_ID = 'zz7778swmx';
const OPT_OUT_KEY = 'ps:analytics-off';

// Admins exclude a browser by visiting any page with ?analytics=off (undo with ?analytics=on); the flag lives in
// localStorage, so neither tracker loads there. Office IPs are also excluded in GA4 (internal traffic filter) and Clarity.
const bootstrap = `(function(w,d){
var k=${JSON.stringify(OPT_OUT_KEY)},m=/[?&]analytics=(on|off)\\b/.exec(location.search);
try{if(m){if(m[1]==='off')localStorage.setItem(k,'1');else localStorage.removeItem(k);alert('parcelscrub analytics '+(m[1]==='off'?'disabled':'enabled')+' for this browser.');}
if(localStorage.getItem(k)==='1')return;}catch(e){}
function load(s){var t=d.createElement('script');t.async=1;t.src=s;d.head.appendChild(t);}
w.dataLayer=w.dataLayer||[];w.gtag=function(){w.dataLayer.push(arguments);};
w.gtag('js',new Date());w.gtag('config',${JSON.stringify(GA_MEASUREMENT_ID)});
load('https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}');
w.clarity=w.clarity||function(){(w.clarity.q=w.clarity.q||[]).push(arguments);};
load('https://www.clarity.ms/tag/${CLARITY_PROJECT_ID}');
})(window,document);`;

// Production builds only, so local dev traffic stays out of the reports.
function analytics(): Plugin {
  return {
    name: 'parcelscrub-analytics',
    apply: 'build',
    transformIndexHtml: () => [{ tag: 'script', children: bootstrap, injectTo: 'head' }],
  };
}

export default defineConfig({
  plugins: [react(), analytics()],
  resolve: {
    alias: {
      '@shared': path.resolve(webDir, '../shared'),
    },
  },
  server: {
    host: true,
    allowedHosts: true,
    strictPort: false,
    proxy: {
      '/api': 'http://localhost:7071',
      '/img/building': { target: 'http://localhost:7071', rewrite: (p) => `/api${p}` },
    },
    fs: {
      allow: [workspaceRoot],
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom'],
          fluent: ['@fluentui/react-components'],
        },
      },
    },
  },
});
