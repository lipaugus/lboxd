const CACHE_PREFIX = "lboxd-dreams:";
const CACHE_LIMIT = 80;

function getUserCacheKey(username) {
  return `${CACHE_PREFIX}user:${username.toLowerCase()}`;
}

export function getCachedUser(username) {
  try {
    const raw = localStorage.getItem(getUserCacheKey(username));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setCachedUser(username, data) {
  try {
    localStorage.setItem(getUserCacheKey(username), JSON.stringify({
      savedAt: Date.now(),
      data
    }));
    pruneCache();
  } catch {
    // The app can continue normally when storage is unavailable or full.
  }
}

export function getCachedMovie(tmdbId) {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}movie:${tmdbId}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setCachedMovie(tmdbId, data) {
  try {
    localStorage.setItem(`${CACHE_PREFIX}movie:${tmdbId}`, JSON.stringify({
      savedAt: Date.now(),
      data
    }));
  } catch {
    // Cache is optional.
  }

  export function getLastUsername() {
    return localStorage.getItem(`${CACHE_PREFIX}last-username`) || "";
  }

  export function setLastUsername(username) {
    localStorage.setItem(`${CACHE_PREFIX}last-username`, username);
  }
}

function pruneCache() {
  const entries = [];
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (!key || !key.startsWith(CACHE_PREFIX)) continue;
    try {
      const value = JSON.parse(localStorage.getItem(key));
      entries.push({ key, savedAt: value.savedAt || 0 });
    } catch {
      localStorage.removeItem(key);
    }
  }
  entries.sort((a, b) => a.savedAt - b.savedAt);
  while (entries.length > CACHE_LIMIT) {
    localStorage.removeItem(entries.shift().key);
  }
}
