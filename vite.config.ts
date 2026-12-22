import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {execFileSync} from 'child_process';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

const PROTOTYPE_FILES = [
  'index.html',
  'reconciliation.html',
  'summary.js',
  'stock.js',
  'scene.js',
  'inventory.js',
  'jszip.min.js',
  'export.js',
  'workbook.js',
  'review.js',
  'ledger.js',
  'transfers.js',
  'shared.js',
  'app.js',
  'links.js',
  'app.css',
  'layout.css',
  'desktop-ui.css',
  'unify.css',
  'AGENTS.md',
  'README.md',
  'SITE-README.md',
];

const PROTOTYPE_DIRS = ['docs', 'feedback', 'collaboration'];

const MIME_MAP: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.zip': 'application/zip',
  '.md': 'text/markdown; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function buildSourceZip(rootDir: string, outPath: string) {
  const py = [
    'import os, sys, zipfile',
    'root, out = sys.argv[1], sys.argv[2]',
    'files = sys.argv[3].split("|")',
    'dirs = sys.argv[4].split("|")',
    'with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:',
    '  for f in files:',
    '    p = os.path.join(root, f)',
    '    if os.path.isfile(p):',
    '      z.write(p, f)',
    '  for d in dirs:',
    '    dp = os.path.join(root, d)',
    '    if os.path.isdir(dp):',
    '      for r, _, fs in os.walk(dp):',
    '        for fn in fs:',
    '          fp = os.path.join(r, fn)',
    '          z.write(fp, os.path.relpath(fp, root))',
  ].join('\n');
  execFileSync('python3', ['-c', py, rootDir, outPath, PROTOTYPE_FILES.join('|'), PROTOTYPE_DIRS.join('|')]);
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Serve classic prototype files and on-demand source zip in dev server
      {
        name: 'serve-shishu-prototype',
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
            if (urlPath === '/xingcheng-prototype-v1.3.zip') {
              const zipPath = path.resolve(__dirname, 'dist', 'xingcheng-prototype-v1.3.zip');
              try {
                fs.mkdirSync(path.dirname(zipPath), {recursive: true});
                buildSourceZip(__dirname, zipPath);
                res.setHeader('Content-Type', 'application/zip');
                res.setHeader('Content-Disposition', 'attachment; filename="xingcheng-prototype-v1.3.zip"');
                fs.createReadStream(zipPath).pipe(res);
                return;
              } catch (err) {
                next(err);
                return;
              }
            }
            if (urlPath === '/' || urlPath === '/index.html' || urlPath === '/reconciliation.html') {
              const filePath = path.resolve(__dirname, urlPath === '/' ? 'index.html' : urlPath.slice(1));
              if (fs.existsSync(filePath)) {
                res.setHeader('Content-Type', 'text/html; charset=utf-8');
                res.end(fs.readFileSync(filePath));
                return;
              }
            }
            const rel = urlPath.slice(1);
            if (PROTOTYPE_FILES.includes(rel)) {
              const filePath = path.resolve(__dirname, rel);
              if (fs.existsSync(filePath)) {
                const ext = path.extname(rel).toLowerCase();
                res.setHeader('Content-Type', MIME_MAP[ext] || 'application/octet-stream');
                res.end(fs.readFileSync(filePath));
                return;
              }
            }
            next();
          });
        },
      },
      // Copies src/assets and classic prototype files into dist/, and generates downloadable zip.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          if (fs.existsSync(distDir)) {
            for (const f of PROTOTYPE_FILES) {
              const src = path.resolve(__dirname, f);
              if (fs.existsSync(src)) {
                fs.copyFileSync(src, path.resolve(distDir, f));
              }
            }
            for (const d of PROTOTYPE_DIRS) {
              const src = path.resolve(__dirname, d);
              if (fs.existsSync(src)) {
                fs.cpSync(src, path.resolve(distDir, d), {recursive: true, force: true});
              }
            }
            try {
              buildSourceZip(__dirname, path.resolve(distDir, 'xingcheng-prototype-v1.3.zip'));
            } catch (e) {
              console.warn('zip generation skipped:', e);
            }
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
