import { fetchPublicLists, fetchSelectedMovies } from "./letterboxd.js";
import { lookupFilmIds, saveFilmIds } from "./supabase.js";
import { fetchMovie } from "./tmdb.js";
import { createTriStateFilter } from "./filters.js";
import { getCachedUser, setCachedUser, getCachedMovie, setCachedMovie, getLastUsername, setLastUsername } from "./cache.js";

const state = {
  username: "",
  movies: [],
  filmQueries: [],
  country: "AR",
  genreFilter: null,
  providerFilter: null,
  originFilter: null,
  languageFilter: null
};

const elements = {
  form: document.getElementById("username-form"),
  username: document.getElementById("username-input"),
  submit: document.getElementById("submit-button"),
  progressSection: document.getElementById("progress-section"),
  progressStatus: document.getElementById("progress-status"),
  progressBar: document.getElementById("progress-bar"),
  sourceSection: document.getElementById("source-section"),
  watchlist: document.getElementById("watchlist-option"),
  lists: document.getElementById("lists-container"),
  retrieve: document.getElementById("retrieve-button"),
  controls: document.getElementById("controls-section"),
  filtersToggle: document.getElementById("filters-toggle"),
  filtersPanel: document.getElementById("filters-panel"),
  country: document.getElementById("country-select"),
  digital: document.getElementById("digital-filter"),
  theatrical: document.getElementById("theatrical-filter"),
  runtime: document.getElementById("runtime-slider"),
  runtimeOutput: document.getElementById("runtime-output"),
  sort: document.getElementById("sort-select"),
  resultsCount: document.getElementById("results-count"),
  moviesList: document.getElementById("movies-list"),
  tooltip: document.getElementById("tooltip")
};

const countryNames = {
  AR: "Argentina", US: "United States", MX: "Mexico", ES: "Spain", FR: "France",
  GB: "United Kingdom", DE: "Germany", IT: "Italy", JP: "Japan", KR: "South Korea",
  CN: "China", HK: "Hong Kong", BR: "Brazil", CL: "Chile", CO: "Colombia",
  CA: "Canada", AU: "Australia", NZ: "New Zealand", IN: "India"
};

const languageNames = {
  en: "English", es: "Spanish", fr: "French", de: "German", it: "Italian",
  pt: "Portuguese", ja: "Japanese", ko: "Korean", zh: "Chinese", cn: "Cantonese",
  hi: "Hindi", ar: "Arabic", ru: "Russian", tr: "Turkish", nl: "Dutch",
  sv: "Swedish", da: "Danish", no: "Norwegian", fi: "Finnish", pl: "Polish"
};

function setProgress(percent, message) {
  elements.progressSection.classList.remove("is-hidden");
  elements.progressBar.value = percent;
  elements.progressStatus.textContent = message;
}

function finishProgress(message = "Done") {
  setProgress(100, message);
  window.setTimeout(() => elements.progressSection.classList.add("is-hidden"), 700);
}

function normalizeUsername(value) {
  return value.trim().replace(/^@/, "").replace(/\/+$/, "");
}

function renderListSources(lists) {
  elements.watchlist.replaceChildren();
  const watchLabel = document.createElement("label");
  const watchInput = document.createElement("input");
  watchInput.type = "checkbox";
  watchInput.value = "watchlist";
  watchLabel.append(watchInput, " Watchlist");
  elements.watchlist.append(watchLabel);

  elements.lists.replaceChildren();
  lists.forEach((list) => {
    const row = document.createElement("div");
    row.className = "list-option";
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.value = list.url;
    label.append(input, ` ${list.title}`);
    row.append(label);
    elements.lists.append(row);
  });
}

function getSelectedSources() {
  const sources = [];
  elements.watchlist.querySelectorAll("input:checked").forEach((input) => sources.push(input.value));
  elements.lists.querySelectorAll("input:checked").forEach((input) => sources.push(input.value));
  return sources;
}

elements.form.addEventListener("submit", async (event) => {
  event.preventDefault();
  state.username = normalizeUsername(elements.username.value);
  if (!state.username) return;
  setLastUsername(state.username);
  elements.submit.disabled = true;

  try {
    setProgress(8, "Loading public lists...");
    const result = await fetchPublicLists(state.username);
    renderListSources(result.lists || []);
    elements.sourceSection.classList.remove("is-hidden");
    setProgress(100, "Select lists and retrieve movies.");
  } catch (error) {
    setProgress(100, `Could not load lists: ${error.message}`);
  } finally {
    elements.submit.disabled = false;
  }
});

elements.retrieve.addEventListener("click", async () => {
  const sources = getSelectedSources();
  if (!sources.length) {
    setProgress(100, "Select at least one list or the Watchlist.");
    return;
  }

  elements.retrieve.disabled = true;
  try {
    setProgress(12, "Retrieving movies from selected sources...");
    const movieResult = await fetchSelectedMovies(state.username, sources);
    const filmQueries = [...new Set(movieResult.filmQueries || [])];
    state.filmQueries = filmQueries;
    setProgress(28, `Cross-matching ${filmQueries.length} unique movies...`);

    const knownRows = await lookupFilmIds(filmQueries);
    const knownMap = new Map(knownRows.map((row) => [row.film_query, row]));
    const missing = filmQueries.filter((query) => !knownMap.has(query));
    const resolvedRows = [];

    for (let i = 0; i < missing.length; i += 1) {
      const query = missing[i];
      setProgress(28 + Math.round((i / Math.max(missing.length, 1)) * 20),
        `Resolving Letterboxd movie ${i + 1} of ${missing.length}...`);
      const response = await fetch(`/api/letterboxd?kind=resolve&film_query=${encodeURIComponent(query)}`);
      if (!response.ok) throw new Error(await response.text());
      const resolved = await response.json();
      knownMap.set(query, resolved);
      resolvedRows.push(resolved);
    }

    if (resolvedRows.length) await saveFilmIds(resolvedRows);

    const tmdbIds = [...new Set(filmQueries.map((query) => knownMap.get(query)?.tmdb_id).filter(Boolean))];
    setProgress(50, `Loading data for ${tmdbIds.length} movies...`);
    const movies = [];

    for (let i = 0; i < tmdbIds.length; i += 1) {
      const tmdbId = String(tmdbIds[i]);
      let movie = getCachedMovie(tmdbId)?.data || null;
      if (!movie) {
        movie = await fetchMovie(tmdbId);
        setCachedMovie(tmdbId, movie);
      }
      const filmQuery = filmQueries.find((query) => String(knownMap.get(query)?.tmdb_id) === tmdbId);
      movies.push(normalizeMovie(movie, filmQuery));
      setProgress(50 + Math.round(((i + 1) / tmdbIds.length) * 45),
        `Loading TMDB movie ${i + 1} of ${tmdbIds.length}...`);
    }

    state.movies = movies;
    setCachedUser(state.username, { lists: movieResult.lists || [], movies });
    setupFilters();
    renderMovies();
    elements.controls.classList.remove("is-hidden");
    finishProgress("All movies loaded.");
  } catch (error) {
    setProgress(100, `Could not retrieve movies: ${error.message}`);
  } finally {
    elements.retrieve.disabled = false;
  }
});

function normalizeMovie(movie, filmQuery) {
  const releaseResults = movie.release_dates?.results || [];
  const digitalDates = releaseResults.flatMap((country) =>
    (country.release_dates || []).filter((release) => release.type === 4).map((release) => release.release_date)
  );
  const digitalDate = digitalDates.length ? digitalDates.sort()[0] : null;

  const countryReleases = releaseResults.find((country) => country.iso_3166_1 === state.country);
  const theatricalRelease = (countryReleases?.release_dates || []).find((release) => release.type === 3);

  return {
    ...movie,
    filmQuery,
    digitalReleaseDate: digitalDate,
    theatricalReleaseDate: theatricalRelease?.release_date || null
  };
}

function setupCountrySelect() {
  elements.country.replaceChildren();
  Object.entries(countryNames).forEach(([code, name]) => {
    const option = document.createElement("option");
    option.value = code;
    option.textContent = name;
    elements.country.append(option);
  });
  elements.country.value = state.country;
  elements.country.addEventListener("change", () => {
    state.country = elements.country.value;
    state.movies = state.movies.map((movie) => {
      const releaseResults = movie.release_dates?.results || [];
      const countryReleases = releaseResults.find((country) => country.iso_3166_1 === state.country);
      const theatricalRelease = (countryReleases?.release_dates || []).find((release) => release.type === 3);
      return { ...movie, theatricalReleaseDate: theatricalRelease?.release_date || null };
    });
    setupProviderFilter();
    renderMovies();
  });
}

function setupFilters() {
  setupCountrySelect();

  const genres = [...new Set(state.movies.flatMap((movie) => movie.genres?.map((genre) => genre.id) || []))];
  const genreNames = new Map(state.movies.flatMap((movie) => movie.genres || []).map((genre) => [genre.id, genre.name]));
  state.genreFilter = createTriStateFilter("genre-filter", genres, (id) => genreNames.get(id) || id);

  setupProviderFilter();

  const origins = [...new Set(state.movies.flatMap((movie) => movie.origin_country || []))];
  state.originFilter = createTriStateFilter("origin-filter", origins, (code) => countryNames[code] || code);

  const languages = [...new Set(state.movies.map((movie) => movie.original_language).filter(Boolean))];
  state.languageFilter = createTriStateFilter("language-filter", languages, (code) => languageNames[code] || code);

  document.querySelectorAll(".option-filter").forEach((container) => {
    container.addEventListener("filterchange", renderMovies);
  });
  elements.digital.addEventListener("change", renderMovies);
  elements.theatrical.addEventListener("change", renderMovies);
  elements.runtime.addEventListener("input", () => {
    elements.runtimeOutput.textContent = `${elements.runtime.value} min`;
    renderMovies();
  });
  elements.sort.addEventListener("change", renderMovies);
}

function setupProviderFilter() {
  const providers = [...new Set(state.movies.flatMap((movie) => {
    const countryData = movie["watch/providers"]?.results?.[state.country];
    return (countryData?.flatrate || []).map((provider) => provider.provider_id);
  }))];
  const providerNames = new Map();
  state.movies.forEach((movie) => {
    const countryData = movie["watch/providers"]?.results?.[state.country];
    (countryData?.flatrate || []).forEach((provider) => providerNames.set(provider.provider_id, provider.provider_name));
  });
  state.providerFilter = createTriStateFilter("provider-filter", providers, (id) => providerNames.get(id) || id);
}

function getProviderIds(movie) {
  const countryData = movie["watch/providers"]?.results?.[state.country];
  return (countryData?.flatrate || []).map((provider) => provider.provider_id);
}

function hasReleasedToday(date) {
  if (!date) return false;
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  return date.slice(0, 10) <= todayKey;
}

function matchesFilters(movie) {
  if (elements.digital.checked && !hasReleasedToday(movie.digitalReleaseDate)) return false;
  if (elements.theatrical.checked && !hasReleasedToday(movie.theatricalReleaseDate)) return false;
  if (Number(movie.runtime || 0) > Number(elements.runtime.value)) return false;
  if (!state.genreFilter.matches(movie.genres?.map((genre) => genre.id) || [])) return false;
  if (!state.providerFilter.matches(getProviderIds(movie))) return false;
  if (!state.originFilter.matches(movie.origin_country || [])) return false;
  if (!state.languageFilter.matches(movie.original_language ? [movie.original_language] : [])) return false;
  return true;
}

function dateValue(movie, field) {
  if (!movie[field]) return 0;
  return new Date(movie[field]).getTime();
}

function sortedMovies() {
  const sort = elements.sort.value;
  return state.movies.filter(matchesFilters).sort((a, b) => {
    if (sort === "title-asc") return (a.title || "").localeCompare(b.title || "");
    if (sort === "title-desc") return (b.title || "").localeCompare(a.title || "");
    if (sort === "runtime-desc") return (b.runtime || 0) - (a.runtime || 0);
    if (sort === "runtime-asc") return (a.runtime || 0) - (b.runtime || 0);
    if (sort === "theatrical-desc") return dateValue(b, "theatricalReleaseDate") - dateValue(a, "theatricalReleaseDate");
    if (sort === "theatrical-asc") return dateValue(a, "theatricalReleaseDate") - dateValue(b, "theatricalReleaseDate");
    if (sort === "digital-desc") return dateValue(b, "digitalReleaseDate") - dateValue(a, "digitalReleaseDate");
    if (sort === "digital-asc") return dateValue(a, "digitalReleaseDate") - dateValue(b, "digitalReleaseDate");
    return 0;
  });
}

function formatDate(date) {
  return date ? date.slice(0, 10) : "Unknown";
}

function formatYear(movie) {
  if (movie.release_date) return movie.release_date.slice(0, 4);
  if (movie.theatricalReleaseDate) return movie.theatricalReleaseDate.slice(0, 4);
  return "Unknown";
}

function renderMovies() {
  const movies = sortedMovies();
  elements.resultsCount.textContent = `${movies.length} of ${state.movies.length} movies`;
  elements.moviesList.replaceChildren();

  movies.forEach((movie) => {
    const card = document.createElement("article");
    card.className = "movie-card";

    const poster = document.createElement("img");
    poster.className = "movie-poster";
    poster.alt = `${movie.title || movie.original_title} poster`;
    poster.loading = "lazy";
    poster.src = movie.poster_path ? `https://image.tmdb.org/t/p/original${movie.poster_path}` : "";

    const details = document.createElement("div");
    details.className = "movie-details";
    const titleButton = document.createElement("button");
    titleButton.type = "button";
    titleButton.className = "movie-title-button";
    titleButton.textContent = movie.title || movie.original_title;
    titleButton.addEventListener("click", (event) => openTooltip(movie, event.currentTarget));

    const meta = document.createElement("div");
    meta.className = "movie-meta";
    meta.innerHTML = `
      <span class="movie-year">Year: ${formatYear(movie)}</span>
      <span class="movie-date">Date: ${formatDate(movie.release_date)}</span>
      <span class="movie-runtime">Runtime: ${movie.runtime || "Unknown"} min</span>
      <span class="movie-digital">Digital: ${formatDate(movie.digitalReleaseDate)}</span>
      <span class="movie-theatrical">Theatrical (${state.country}): ${formatDate(movie.theatricalReleaseDate)}</span>
    `;
    details.append(titleButton, meta);

    const letterboxdButton = document.createElement("button");
    letterboxdButton.type = "button";
    letterboxdButton.className = "letterboxd-button";
    letterboxdButton.title = "Open on Letterboxd";
    letterboxdButton.addEventListener("click", () => {
      window.open(`https://letterboxd.com/film/${movie.filmQuery}/`, "_blank", "noopener,noreferrer");
    });
    const logo = document.createElement("img");
    logo.src = "./images/lboxd-logo.jpeg";
    logo.alt = "Letterboxd";
    letterboxdButton.append(logo);

    card.append(poster, details, letterboxdButton);
    elements.moviesList.append(card);
  });
}

function openTooltip(movie, anchor) {
  const providerData = movie["watch/providers"]?.results?.[state.country];
  const providers = (providerData?.flatrate || []).map((provider) => provider.provider_name).join(", ") || "None";
  const genres = (movie.genres || []).map((genre) => genre.name).join(", ") || "Unknown";
  const origins = (movie.origin_country || []).map((code) => countryNames[code] || code).join(", ") || "Unknown";
  const language = languageNames[movie.original_language] || movie.original_language || "Unknown";

  elements.tooltip.innerHTML = `
    <p class="tooltip-line"><strong>Original title:</strong> ${movie.original_title || "Unknown"}</p>
    <p class="tooltip-line"><strong>Spanish title:</strong> ${movie.title || "Unknown"}</p>
    <p class="tooltip-line"><strong>Genres:</strong> ${genres}</p>
    <p class="tooltip-line"><strong>Primary language:</strong> ${language}</p>
    <p class="tooltip-line"><strong>Countries of origin:</strong> ${origins}</p>
    <p class="tooltip-line"><strong>Streaming (${state.country}):</strong> ${providers}</p>
    <p class="tooltip-line"><strong>Digital release:</strong> ${formatDate(movie.digitalReleaseDate)}</p>
    <p class="tooltip-line"><strong>Theatrical release (${state.country}):</strong> ${formatDate(movie.theatricalReleaseDate)}</p>
  `;
  elements.tooltip.classList.remove("is-hidden");

  const rect = anchor.getBoundingClientRect();
  const left = Math.min(rect.left, window.innerWidth - 376);
  const top = rect.bottom + 8;
  elements.tooltip.style.left = `${Math.max(16, left)}px`;
  elements.tooltip.style.top = `${Math.min(top, window.innerHeight - 260)}px`;
}

elements.filtersToggle.addEventListener("click", () => {
  const expanded = elements.filtersToggle.getAttribute("aria-expanded") === "true";
  elements.filtersToggle.setAttribute("aria-expanded", String(!expanded));
  elements.filtersPanel.classList.toggle("is-hidden", expanded);
});

document.addEventListener("click", (event) => {
  if (elements.tooltip.classList.contains("is-hidden")) return;
  if (!elements.tooltip.contains(event.target) && !event.target.classList.contains("movie-title-button")) {
    elements.tooltip.classList.add("is-hidden");
  }
});

window.addEventListener("resize", () => elements.tooltip.classList.add("is-hidden"));

const lastUsername = getLastUsername();
if (lastUsername) elements.username.value = lastUsername;
const remembered = lastUsername ? getCachedUser(lastUsername) : null;
if (remembered?.data?.movies?.length) {
  state.username = lastUsername;
  state.movies = remembered.data.movies;
  setupFilters();
  renderMovies();
  elements.controls.classList.remove("is-hidden");
  elements.resultsCount.textContent = `${state.movies.length} remembered movies`;
}
