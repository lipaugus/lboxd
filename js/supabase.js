export async function lookupFilmIds(filmQueries) {
  if (!filmQueries.length) return [];
  const response = await fetch("/api/film-ids", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "lookup", film_queries: filmQueries })
  });
  if (!response.ok) throw new Error(await response.text());
  return response.json();
}

export async function saveFilmIds(rows) {
  if (!rows.length) return;
  const response = await fetch("/api/film-ids", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "upsert", rows })
  });
  if (!response.ok) throw new Error(await response.text());
}
