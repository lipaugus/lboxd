export async function fetchMovie(tmdbId) {
  const response = await fetch(`/api/tmdb?id=${encodeURIComponent(tmdbId)}&language=es-MX`);
  if (!response.ok) throw new Error(await response.text());
  return response.json();
}
