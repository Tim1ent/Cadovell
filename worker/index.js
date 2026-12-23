import { handleMusicRequest } from "./music.js";
import { handleModelRequest } from './models.js';
import { handleNeteaseH5Request } from './netease-h5.js';
export default {
  async fetch(request, env) {
    const account = await handleNeteaseH5Request(request, env);
    if (account) return account;
    const model = await handleModelRequest(request);
    if (model) return model;
    const music = await handleMusicRequest(request);
    if (music) return music;
    const response = await env.ASSETS.fetch(request);
    const acceptsHtml = request.headers.get("accept")?.includes("text/html");

    if (
      response.status !== 404 ||
      !acceptsHtml ||
      !["GET", "HEAD"].includes(request.method)
    ) {
      return response;
    }

    const indexUrl = new URL(request.url);
    indexUrl.pathname = "/index.html";
    indexUrl.search = "";
    return env.ASSETS.fetch(new Request(indexUrl, request));
  },
};
