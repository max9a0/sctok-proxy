export default {
  async fetch(request) {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Content-Type": "application/json; charset=utf-8"
    };

    const json = (body, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: cors });

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    if (request.method !== "GET") {
      return json({ error: "Используй GET-запрос" }, 405);
    }

    const incoming = new URL(request.url);
    const lookup = incoming.searchParams.get("action") === "lookup";

    const apple = new URL(
      lookup
        ? "https://itunes.apple.com/lookup"
        : "https://itunes.apple.com/search"
    );

    if (lookup) {
      const id = incoming.searchParams.get("id");
      if (!id) return json({ error: "Укажи ID" }, 400);
      apple.searchParams.set("id", id);
    } else {
      const term = incoming.searchParams.get("term");
      if (!term || !term.trim()) {
        return json({ error: "Укажи название трека" }, 400);
      }
      apple.searchParams.set("term", term.trim());
      apple.searchParams.set("media", "music");
    }

    apple.searchParams.set("country", incoming.searchParams.get("country") || "DE");
    apple.searchParams.set("entity", incoming.searchParams.get("entity") || "song");
    apple.searchParams.set("limit", incoming.searchParams.get("limit") || "30");

    try {
      const response = await fetch(apple.toString(), {
        method: "GET",
        headers: {
          "Accept": "application/json"
        }
      });

      const raw = await response.text();

      let data;
      try {
        data = JSON.parse(raw);
      } catch {
        return json({
          error: "Apple вернул не JSON",
          appleStatus: response.status,
          details: raw.slice(0, 500)
        }, 502);
      }

      if (!response.ok) {
        return json({
          error: "Apple API вернул ошибку",
          appleStatus: response.status,
          details: data
        }, 502);
      }

      return json(data);
    } catch (error) {
      return json({
        error: "Не удалось подключиться к Apple API",
        details: String(error)
      }, 502);
    }
  }
};
