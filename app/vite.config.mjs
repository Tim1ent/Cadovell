import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { handleMusicRequest } from "./worker/music.js";
import { handleModelRequest } from './worker/models.js';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createModelFileFetcher } from './scripts/model-file-cache.mjs';
import { fileURLToPath } from 'node:url';
import { createLocalAlignmentApi } from './scripts/local-alignment-api.mjs';
import { createVocalSeparationApi } from './scripts/vocal-separation-api.mjs';
import { createNeteaseAccountApi } from './scripts/netease-account-api.mjs';
import { createNeteaseCliAccount } from './scripts/netease-cli-account.mjs';
import { createOriginalAudioStore } from './scripts/original-audio-store.mjs';
import { createDesktopFloatingApi } from './scripts/desktop-floating-api.mjs';
import { createMusicWebApi } from './scripts/music-web-api.mjs';
const modelFetcher=createModelFileFetcher({directory:fileURLToPath(new URL('./.local/alignment-model-cache/',import.meta.url))});
function musicApi() {
  const configure = (server) => {
    const root=fileURLToPath(new URL('.',import.meta.url));
    const desktopFloating = createDesktopFloatingApi(root);
    server.middlewares.use(desktopFloating);
    server.httpServer?.once('close', desktopFloating.close);
    const webMusic=createMusicWebApi();
    server.middlewares.use(webMusic);
    server.httpServer?.once('close',webMusic.close);
    const account=createNeteaseAccountApi({root,official:createNeteaseCliAccount(root)});
    const originals=createOriginalAudioStore({root,resolveRemote:account.resolve});
    server.middlewares.use(originals);
    server.httpServer?.once('close',()=>originals.close());
    server.middlewares.use(account);
    server.httpServer?.once('close',()=>account.close());
    const local=createLocalAlignmentApi({root,resolveRemote:account.resolve,readRemoteAudio:originals.readAudio});
    server.middlewares.use(local);
    server.httpServer?.once('close',()=>local.close());
    const vocals=createVocalSeparationApi({root,resolveRemote:account.resolve,readRemoteAudio:originals.readAudio});
    server.middlewares.use(vocals);
    server.httpServer?.once('close',()=>vocals.close());
    server.middlewares.use(async (req, res, next) => {
      if (req.url?.startsWith('/api/alignment-model/')) {
        const controller = new AbortController();
        res.on('close', () => controller.abort());
        const request = new Request(`http://${req.headers.host}${req.url}`, { method:req.method, signal:controller.signal });
        const response = await handleModelRequest(request,modelFetcher);
        res.writeHead(response.status, Object.fromEntries(response.headers));
        if (response.body) {
          try { await pipeline(Readable.fromWeb(response.body), res); }
          catch { res.destroy(); }
        } else res.end();
        return;
      }
      if (
        ![
          "/api/music/import",
          "/api/music/resolve",
          "/api/music/lyrics",
          "/api/music/cover",
        ].includes(req.url?.split("?")[0])
      )
        return next();
      try {
        let size = 0;
        const chunks = [];
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 4096) {
            res.writeHead(413, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "分享链接过长。" }));
            return;
          }
          chunks.push(chunk);
        }
        const headers = new Headers();
        for (const [key, value] of Object.entries(req.headers)) {
          if (typeof value === "string") headers.set(key, value);
        }
        const request = new Request(`http://${req.headers.host}${req.url}`, {
          method: req.method,
          headers,
          ...(!["GET", "HEAD"].includes(req.method)
            ? { body: Buffer.concat(chunks) }
            : {}),
        });
        const reply = await handleMusicRequest(request);
        res.writeHead(reply.status, Object.fromEntries(reply.headers));
        res.end(Buffer.from(await reply.arrayBuffer()));
      } catch {
        res.writeHead(502, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "导入服务暂时不可用，请稍后重试。" }));
      }
    });
  };
  return {
    name: "pocket-music-api",
    configureServer: configure,
    configurePreviewServer: configure,
  };
}

export default defineConfig({
  cacheDir: ".local/node_modules/.vite",
  resolve: { dedupe: ["react", "react-dom"],alias:{'@':fileURLToPath(new URL('./src',import.meta.url))} },
  build: {
    outDir: "dist/client",
    rollupOptions: {
      input: {
        player: fileURLToPath(new URL('./index.html', import.meta.url)),
        phone: fileURLToPath(new URL('./phone.html', import.meta.url)),
        floating: fileURLToPath(new URL('./floating.html', import.meta.url)),
      },
    },
  },
  worker: { format: "es" },
  optimizeDeps: {
    include: ["react", "react-dom/client", "music-metadata", "@huggingface/transformers"],
  },
  server: {
    host: "0.0.0.0",
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.local/**'] },
    watch: { ignored: ['**/.local/**'] },
    allowedHosts: ["terminal.local"],
    warmup: {
      clientFiles: ["./src/main.jsx"],
    },
  },
  plugins: [react(), musicApi()],
});
