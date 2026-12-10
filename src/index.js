export default {
  async fetch(request) {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Content-Type": "application/json; charset=utf-8"
    };

    const json = (body, status = 200, extraHeaders = {}) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { ...cors, ...extraHeaders }
      });

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    if (request.method !== "GET") {
      return json({ error: "Используй GET-запрос" }, 405);
    }

    const incoming = new URL(request.url);

    // Audius public read-only search and audio streaming.
    if (incoming.searchParams.get("source") === "audius") {
      const action = incoming.searchParams.get("action") || "search";

      if (action === "stream") {
        const id = incoming.searchParams.get("id");
        if (!id || !/^[a-zA-Z0-9_-]+$/.test(id)) {
          return json({ error: "Укажи корректный ID трека Audius" }, 400);
        }

        try {
          const headers = {};
          const range = request.headers.get("Range");
          if (range) headers.Range = range;

          const upstream = await fetch(
            "https://api.audius.co/v1/tracks/" + encodeURIComponent(id) + "/stream",
            { headers, redirect: "follow" }
          );

          if (!upstream.ok) {
            return json({
              error: "Audius не смог отдать аудио",
              audiusStatus: upstream.status
            }, upstream.status);
          }

          const audioHeaders = {
            ...cors,
            "Content-Type": upstream.headers.get("Content-Type") || "audio/mpeg",
            "Cache-Control": "public, max-age=3600",
            "Accept-Ranges": upstream.headers.get("Accept-Ranges") || "bytes"
          };
          const contentLength = upstream.headers.get("Content-Length");
          if (contentLength) audioHeaders["Content-Length"] = contentLength;
          const contentRange = upstream.headers.get("Content-Range");
          if (contentRange) audioHeaders["Content-Range"] = contentRange;

          return new Response(upstream.body, {
            status: upstream.status,
            headers: audioHeaders
          });
        } catch (error) {
          return json({ error: "Ошибка потока Audius", details: String(error) }, 502);
        }
      }

      const term = incoming.searchParams.get("term");
      if (!term || !term.trim()) {
        return json({ error: "Укажи название трека" }, 400);
      }

      const audiusUrl = new URL("https://api.audius.co/v1/tracks/search");
      audiusUrl.searchParams.set("query", term.trim());
      audiusUrl.searchParams.set("limit", incoming.searchParams.get("limit") || "25");
      audiusUrl.searchParams.set("sort_method", "relevant");

      try {
        const upstream = await fetch(audiusUrl.toString(), {
          headers: { "Accept": "application/json" }
        });
        const raw = await upstream.text();
        let data;
        try {
          data = JSON.parse(raw);
        } catch {
          return json({
            error: "Audius вернул не JSON",
            audiusStatus: upstream.status,
            details: raw.slice(0, 300)
          }, 502);
        }

        if (!upstream.ok) {
          return json({
            error: "Audius API вернул ошибку",
            audiusStatus: upstream.status,
            details: data
          }, upstream.status === 429 ? 429 : 502);
        }

        return json(data, 200, {
          "Cache-Control": "public, max-age=300"
        });
      } catch (error) {
        return json({
          error: "Не удалось подключиться к Audius",
          details: String(error)
        }, 502);
      }
    }
    const lookup = incoming.searchParams.get("action") === "lookup";
    const apple = new URL(
      lookup
        ? "https://itunes.apple.com/lookup"
        : "https://itunes.apple.com/search"
    );

    if (lookup) {
      const id = incoming.searchParams.get("id");
      if (!id) return json({ error: "Укажи ID" }, 400);
      apple.searchParams.set("id", id.trim());
    } else {
      const term = incoming.searchParams.get("term");
      if (!term || !term.trim()) {
        return json({ error: "Укажи название трека" }, 400);
      }
      // Normalize the query so small differences do not create duplicate requests.
      apple.searchParams.set("term", term.trim().split(" ").filter(Boolean).join(" "));
      apple.searchParams.set("media", "music");
    }

    apple.searchParams.set("country", (incoming.searchParams.get("country") || "DE").toUpperCase());
    apple.searchParams.set("entity", incoming.searchParams.get("entity") || "song");
    apple.searchParams.set("limit", incoming.searchParams.get("limit") || "30");

    // Cache successful Apple responses: search results for 6 hours, lookups for 24 hours.
    // The cache key is built from the normalized Apple URL, not the incoming URL.
    const cache = caches.default;
    const cacheKey = new Request(apple.toString(), { method: "GET" });
    const cached = await cache.match(cacheKey);

    if (cached) {
      const headers = new Headers(cached.headers);
      headers.set("Access-Control-Allow-Origin", "*");
      headers.set("X-SoundTok-Cache", "HIT");
      return new Response(cached.body, {
        status: cached.status,
        headers
      });
    }

    try {
      const response = await fetch(apple.toString(), {
        method: "GET",
        headers: { "Accept": "application/json" }
      });

      const raw = await response.text();
      let data;

      try {
        data = JSON.parse(raw);
      } catch {
        if (response.status === 429) {
          return json({
            error: "Apple временно ограничил запросы. Подожди немного и попробуй снова.",
            appleStatus: 429,
            details: raw.slice(0, 300)
          }, 429, { "Retry-After": response.headers.get("Retry-After") || "60" });
        }

        return json({
          error: "Apple вернул не JSON",
          appleStatus: response.status,
          details: raw.slice(0, 300)
        }, 502);
      }

      if (!response.ok) {
        return json({
          error: "Apple API вернул ошибку",
          appleStatus: response.status,
          details: data
        }, response.status === 429 ? 429 : 502);
      }

      const ttl = lookup ? 86400 : 21600;
      const result = new Response(JSON.stringify(data), {
        status: 200,
        headers: {
          ...cors,
          "Cache-Control": `public, max-age=${ttl}`,
          "X-SoundTok-Cache": "MISS"
        }
      });

      // Store only successful responses. Never cache Apple errors or rate limits.
      await cache.put(cacheKey, result.clone());

      return result;
    } catch (error) {
      return json({
        error: "Не удалось подключиться к Apple API",
        details: String(error)
      }, 502);
    }
  }
};
