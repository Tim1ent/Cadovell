#!/usr/bin/env node
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const index = path.join(dist, "client", "index.html");
const worker = path.join(root, "worker", "index.js");
const hosting = path.join(root, "worker", "hosting.example.json");

for (const file of [index, worker, hosting]) {
  if (!existsSync(file)) throw new Error("Missing Sites build input: " + file);
}

mkdirSync(path.join(dist, "server"), { recursive: true });
mkdirSync(path.join(dist, ".openai"), { recursive: true });
copyFileSync(worker, path.join(dist, "server", "index.js"));
copyFileSync(
  path.join(root, "worker", "music.js"),
  path.join(dist, "server", "music.js"),
);
copyFileSync(hosting, path.join(dist, ".openai", "hosting.json"));
copyFileSync(path.join(root, "worker", "models.js"), path.join(dist, "server", "models.js"));
copyFileSync(path.join(root, "worker", "netease-h5.js"), path.join(dist, "server", "netease-h5.js"));
copyFileSync(path.join(root, "worker", "netease-open-api.js"), path.join(dist, "server", "netease-open-api.js"));
copyFileSync(path.join(root, "worker", "netease-h5-storage.js"), path.join(dist, "server", "netease-h5-storage.js"));

mkdirSync(path.join(dist,'scripts'),{recursive:true});
copyFileSync(path.join(root,'scripts/netease-h5-schema.sql'),path.join(dist,'scripts/netease-h5-schema.sql'));
copyFileSync(path.join(root,'worker/netease-h5-session-object.js'),path.join(dist,'server/netease-h5-session-object.js'));
console.log(
  "Prepared Sites build: dist/server/index.js and dist/.openai/hosting.json",
);


