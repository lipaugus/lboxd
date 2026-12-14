async function apiFetch(path) {
  const response = await fetch(path);
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Request failed: ${response.status}`);
  }
  return response.json();
}

export async function fetchPublicLists(username) {
  return apiFetch(`/api/letterboxd?username=${encodeURIComponent(username)}&kind=lists`);
}

export async function fetchSelectedMovies(username, selectedSources) {
  const sources = selectedSources.map((source) => encodeURIComponent(source));
  const query = sources.map((source) => `source=${source}`).join("&");
  return apiFetch(`/api/letterboxd?username=${encodeURIComponent(username)}&kind=movies&${query}`);
}
