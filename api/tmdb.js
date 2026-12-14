module.exports = async function handler(request, response) {
  const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
  const id = url.searchParams.get("id");
  const language = url.searchParams.get("language") || "es-MX";
  const token = process.env.TMDB_API;

  if (!id) return response.status(400).send("A TMDB ID is required.");
  if (!token) return response.status(500).send("TMDB_API is not configured.");

  try {
    const tmdbUrl = `https://api.themoviedb.org/3/movie/${encodeURIComponent(id)}?append_to_response=release_dates%2Cwatch%2Fproviders&language=${encodeURIComponent(language)}`;
    const tmdbResponse = await fetch(tmdbUrl, {
      headers: {
        accept: "application/json",
        Authorization: `Bearer ${token}`
      }
    });
    const body = await tmdbResponse.text();
    if (!tmdbResponse.ok) return response.status(tmdbResponse.status).send(body);
    response.setHeader("Cache-Control", "s-maxage=86400, stale-while-revalidate=604800");
    return response.status(200).send(body);
  } catch (error) {
    return response.status(500).send(error.message || "TMDB request failed.");
  }
};
