// Worker "porownywarka" — pośrednik między porównywarką a SerpApi (Google Zakupy)
// Klucz SerpApi trzymany jako sekret SERPAPI_KEY w ustawieniach workera, nie w kodzie.
const ORIGIN = "https://mrukboj.github.io";

export default {
  async fetch(req, env) {
    const cors = {
      "Access-Control-Allow-Origin": ORIGIN,
      "Access-Control-Allow-Methods": "GET",
      "Vary": "Origin",
      "Content-Type": "application/json; charset=utf-8",
    };
    const out = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: cors });

    if (req.method === "OPTIONS") return new Response(null, { headers: cors });
    // Tylko twoja strona może zużywać pulę wyszukiwań
    if (req.headers.get("Origin") !== ORIGIN) return out({ error: "Brak dostępu" }, 403);
    if (!env.SERPAPI_KEY) return out({ error: "Brak sekretu SERPAPI_KEY w ustawieniach workera" }, 500);

    const u = new URL(req.url);

    // Ile wyszukiwań zostało w tym miesiącu (to zapytanie nie zużywa puli)
    if (u.pathname === "/konto") {
      const r = await fetch("https://serpapi.com/account.json?api_key=" + encodeURIComponent(env.SERPAPI_KEY));
      const j = await r.json();
      if (j.error) return out({ error: j.error }, 502);
      return out({ left: j.plan_searches_left ?? j.total_searches_left ?? null, perMonth: j.searches_per_month ?? null });
    }

    const q = (u.searchParams.get("q") || "").trim().slice(0, 150);
    if (!q) return out({ error: "Pusta fraza" }, 400);

    // t=web: zwykłe Google (dokładne trafienia, np. EAN w cudzysłowie); domyślnie Google Zakupy
    const web = u.searchParams.get("t") === "web";
    const api = new URL("https://serpapi.com/search.json");
    api.search = new URLSearchParams({
      engine: web ? "google" : "google_shopping",
      q,
      gl: "pl",
      hl: "pl",
      google_domain: "google.pl",
      api_key: env.SERPAPI_KEY,
      ...(web ? { num: "20" } : {}),
    }).toString();

    const r = await fetch(api);
    const j = await r.json();
    if (j.error) {
      // „Brak wyników” to nie błąd, tylko pusta lista
      if (/hasn't returned any results/i.test(j.error)) return out({ q, web, items: [] });
      return out({ error: j.error }, 502);
    }

    if (web) {
      const items = (j.organic_results || []).map(x => {
        const ext = x.rich_snippet?.top?.detected_extensions || x.rich_snippet?.bottom?.detected_extensions || {};
        let host = "";
        try { host = new URL(x.link).hostname.replace(/^www\./, ""); } catch (e) {}
        return {
          t: x.title || "", s: x.source || host,
          p: typeof ext.price === "number" ? ext.price : null,
          ps: "", d: "", l: x.link || "", img: x.thumbnail || "",
          m: false, r: x.rating ?? null, n: null, snip: x.snippet || "",
        };
      });
      return out({ q, web: true, items });
    }

    const items = (j.shopping_results || []).map(x => ({
      t: x.title || "",
      s: x.source || "",
      p: typeof x.extracted_price === "number" ? x.extracted_price : null,
      ps: x.price || "",
      d: x.delivery || "",
      l: x.product_link || x.link || "",
      img: x.thumbnail || "",
      m: !!x.multiple_sources,
      r: x.rating ?? null,
      n: x.reviews ?? null,
    }));
    return out({ q, items });
  },
};
