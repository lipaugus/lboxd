const LETTERBOXD_BASE = "https://letterboxd.com";

function decodeHtml(value) {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, "\"")
    .replace(/&#039;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&hellip;/g, "...");
}

function stripTags(value) {
  return decodeHtml(value.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
}

async function fetchHtml(url) {
  const response = await fetch(url, {
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; lboxd-dreams/1.0)",
      "Accept-Language": "en-US,en;q=0.9"
    }
  });
  if (!response.ok) throw new Error(`Letterboxd returned ${response.status}`);
  return response.text();
}

function getLastPage(html) {
  const matches = [...html.matchAll(/\/page\/(\d+)\/?/gi)];
  if (!matches.length) return 1;
  return Math.max(1, ...matches.map((match) => Number(match[1])));
}

async function mapWithConcurrency(items, limit, task) {
  const results = new Array(items.length);
  let index = 0;
  async function worker() {
    while (index < items.length) {
      const current = index++;
      results[current] = await task(items[current], current);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

async function fetchPublicLists(username) {
  const firstUrl = `${LETTERBOXD_BASE}/${encodeURIComponent(username)}/lists/page/1/`;
  const firstHtml = await fetchHtml(firstUrl);
  const lastPage = getLastPage(firstHtml);
  const pages = Array.from({ length: lastPage }, (_, index) =>
    `${LETTERBOXD_BASE}/${encodeURIComponent(username)}/lists/page/${index + 1}/`
  );

  const pageHtml = await mapWithConcurrency(pages, 3, async (url) =>
    url === pages[0] ? firstHtml : fetchHtml(url)
  );

  const lists = [];
  const seen = new Set();
  for (const html of pageHtml) {
    for (const h2Match of html.matchAll(/<h2[^>]*class=["'][^"']*\bname\b[^"']*\bprettify\b[^"']*["'][^>]*>([\s\S]*?)<\/h2>/gi)) {
      const linkMatch = h2Match[1].match(/<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
      if (!linkMatch) continue;
      const title = stripTags(linkMatch[2]);
      let url = linkMatch[1];
      if (url.startsWith("/")) url = `${LETTERBOXD_BASE}${url}`;
      const slugMatch = url.match(/\/list\/([^/?#]+)\/?/i);
      if (!slugMatch) continue;
      const listUrl = slugMatch[1];
      if (!seen.has(listUrl)) {
        seen.add(listUrl);
        lists.push({ title, url: listUrl });
      }
    }
  }
  return { lists };
}

async function fetchMoviesFromSource(username, source) {
  let firstUrl;
  if (source === "watchlist") {
    firstUrl = `${LETTERBOXD_BASE}/${encodeURIComponent(username)}/watchlist/page/1/`;
  } else {
    firstUrl = `${LETTERBOXD_BASE}/${encodeURIComponent(username)}/list/${encodeURIComponent(source)}/page/1/`;
  }

  const firstHtml = await fetchHtml(firstUrl);
  const lastPage = getLastPage(firstHtml);
  const pages = Array.from({ length: lastPage }, (_, index) =>
    source === "watchlist"
      ? `${LETTERBOXD_BASE}/${encodeURIComponent(username)}/watchlist/page/${index + 1}/`
      : `${LETTERBOXD_BASE}/${encodeURIComponent(username)}/list/${encodeURIComponent(source)}/page/${index + 1}/`
  );
  const pageHtml = await mapWithConcurrency(pages, 3, async (url) =>
    url === pages[0] ? firstHtml : fetchHtml(url)
  );

  const queries = [];
  for (const html of pageHtml) {
    for (const match of html.matchAll(/\bdata-item-slug=["']([^"']+)["']/gi)) {
      queries.push(decodeHtml(match[1]));
    }
  }
  return [...new Set(queries)];
}

async function resolveFilmQuery(filmQuery) {
  const url = `${LETTERBOXD_BASE}/film/${encodeURIComponent(filmQuery)}/`;
  const html = await fetchHtml(url);
  const titleMatch = html.match(/<meta[^>]+name=["']production:name["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']production:name["']/i);
  const tmdbMatch = html.match(/\bdata-tmdb-id=["']([^"']+)["']/i);
  if (!tmdbMatch) throw new Error(`No TMDB ID found for ${filmQuery}`);
  return {
    film_query: filmQuery,
    tmdb_id: tmdbMatch[1],
    lboxd_title: titleMatch ? stripTags(titleMatch[1]) : ""
  };
}

module.exports = async function handler(request, response) {
  try {
    const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
    const kind = url.searchParams.get("kind");
    const username = url.searchParams.get("username");

    if (kind === "lists") {
      if (!username) return response.status(400).send("A username is required.");
      const result = await fetchPublicLists(username);
      return response.status(200).json(result);
    }

    if (kind === "resolve") {
      const filmQuery = url.searchParams.get("film_query");
      if (!filmQuery) return response.status(400).send("A film_query is required.");
      const result = await resolveFilmQuery(filmQuery);
      return response.status(200).json(result);
    }

    if (kind === "movies") {
      if (!username) return response.status(400).send("A username is required.");
      const sources = url.searchParams.getAll("source");
      if (!sources.length) return response.status(400).send("A source is required.");
      const groups = await mapWithConcurrency(sources, 3, (source) =>
        fetchMoviesFromSource(username, source)
      );
      const filmQueries = [...new Set(groups.flat())];
      return response.status(200).json({ filmQueries, lists: sources });
    }

    return response.status(400).send("Unknown request kind.");
  } catch (error) {
    console.error(error);
    return response.status(500).send(error.message || "Letterboxd request failed.");
  }
};
