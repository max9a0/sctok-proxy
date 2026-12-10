
export default {
  async fetch(request) {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: cors });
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
      if (!id) {
        return Response.json({ error: "Укажи ID" }, { headers: cors });
      }
      apple.searchParams.set("id", id);
    } else {
      const term = incoming.searchParams.get("term");
      if (!term) {
        return Response.json({ error: "Укажи название трека" }, { headers: cors });
      }
      apple.searchParams.set("term", term);
      apple.searchParams.set("media", "music");
    }

    apple.searchParams.set("country", "DE");
    apple.searchParams.set("entity", incoming.searchParams.get("entity") || "song");
    apple.searchParams.set("limit", incoming.searchParams.get("limit") || "30");

    try {
      const response = await fetch(apple.toString());
      const data = await response.json();

      return new Response(JSON.stringify(data), {
        status: response.status,
        headers: {
          ...cors,
          "Content-Type": "application/json; charset=utf-8"
        }
      });
    } catch {
      return Response.json(
        { error: "Apple API недоступен" },
        { status: 502, headers: cors }
      );
    }
  }
};
