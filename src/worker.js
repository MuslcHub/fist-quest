// Роутер: статика отдаётся через [assets] автоматически, сюда приходят только /ws и /api/*
export { Room } from "./room.js";

export default {
  async fetch(req, env) {
    const url = new URL(req.url);

    if (url.pathname === "/ws") {
      if (req.headers.get("Upgrade") !== "websocket") {
        return new Response("Expected WebSocket", { status: 426 });
      }
      const code = (url.searchParams.get("room") || "").toUpperCase();
      if (!/^[A-Z0-9]{4,8}$/.test(code)) return new Response("Bad room code", { status: 400 });
      const stage = Math.min(999, Math.max(1, parseInt(url.searchParams.get("stage"), 10) || 1));
      // Одна локация (этап) = один Durable Object
      const stub = env.ROOM.get(env.ROOM.idFromName(`${code}:${stage}`));
      return stub.fetch(req);
    }

    if (url.pathname === "/api/top") {
      const top = env.LEADERBOARD ? await env.LEADERBOARD.get("top", "json") : null;
      return Response.json(top || [], { headers: { "Cache-Control": "public, max-age=30" } });
    }

    if (env.ASSETS) return env.ASSETS.fetch(req);
    return new Response("Not found", { status: 404 });
  },
};
