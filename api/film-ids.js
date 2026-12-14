function supabaseConfig() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("SUPABASE_URL and a Supabase key must be configured.");
  return { url: url.replace(/\/$/, ""), key };
}

module.exports = async function handler(request, response) {
  if (request.method !== "POST") return response.status(405).send("Method not allowed.");

  try {
    const { url, key } = supabaseConfig();
    const body = request.body || {};

    if (body.action === "lookup") {
      const queries = (body.film_queries || []).filter(Boolean);
      if (!queries.length) return response.status(200).json([]);
      const inValues = queries.map((query) => encodeURIComponent(query)).join(",");
      const lookupUrl = `${url}/rest/v1/film_ids?select=film_query,tmdb_id,lboxd_title&film_query=in.(${inValues})`;
      const lookup = await fetch(lookupUrl, {
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          Accept: "application/json"
        }
      });
      const text = await lookup.text();
      if (!lookup.ok) return response.status(lookup.status).send(text);
      return response.status(200).send(text);
    }

    if (body.action === "upsert") {
      const rows = body.rows || [];
      if (!rows.length) return response.status(200).json([]);
      const upsert = await fetch(`${url}/rest/v1/film_ids?on_conflict=film_query`, {
        method: "POST",
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
          Prefer: "resolution=merge-duplicates",
          Accept: "application/json"
        },
        body: JSON.stringify(rows)
      });
      const text = await upsert.text();
      if (!upsert.ok) return response.status(upsert.status).send(text);
      return response.status(200).send(text || "[]");
    }

    return response.status(400).send("Unknown database action.");
  } catch (error) {
    return response.status(500).send(error.message || "Database request failed.");
  }
};
