import { copyFileSync, cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const client = path.join(root, 'dist/client');
const server = path.join(root, 'dist/server');
const workspace = path.join(root, '.local/cloudflare-pages-project');
const target = path.join(workspace, 'public');
if (!existsSync(path.join(client, 'index.html')) || !existsSync(path.join(server, 'index.js'))) {
  throw new Error('Run npm run build before preparing the Cloudflare Pages upload.');
}

mkdirSync(target, { recursive: true });
cpSync(client, target, { recursive: true });
cpSync(server, path.join(target, '_worker.js'), { recursive: true });
writeFileSync(path.join(target, '_routes.json'), JSON.stringify({ version: 1, include: ['/api/*'], exclude: [] }));
copyFileSync(path.join(root, 'wrangler.pages.jsonc'), path.join(workspace, 'wrangler.jsonc'));
console.log('Prepared .local/cloudflare-pages-project');
