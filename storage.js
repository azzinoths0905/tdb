import { cardFor } from "./deck.js?v=21";

// Permanent card IDs start at the exact v20 positions. Never renumber or reuse
// an ID when the source file is reordered, so version 3 saves stay readable.
const catalogVersion = 3;
export const roundKey = "kaipai.round.v1";
export const decksKey = "kaipai.decks.v1";

function raw(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return undefined; // inaccessible, distinct from an absent record
  }
}

function unpack(text) {
  try {
    const data = JSON.parse(text);
    return data?.catalog === catalogVersion ? data.value : null;
  } catch {
    return null;
  }
}

function pack(value) {
  return value === null ? null : JSON.stringify({catalog:catalogVersion, value});
}

function write(key, text) {
  if (text === null) localStorage.removeItem(key);
  else localStorage.setItem(key, text);
}

// Serialize the read/check/write across windows. On browsers without Web
// Locks the same check still runs synchronously just before each write.
async function update(key, commit) {
  try {
    return navigator.locks ? await navigator.locks.request(key, commit) : commit();
  } catch {
    return "unavailable";
  }
}

function encode(settings) {
  const {levels, indices, omitted = [], filters = [], previous} = settings;
  return {levels, indices, omitted:[...omitted], filters:[...filters].map(([key, values]) => [key, [...values]]), previous};
}

function decode(data, catalog) {
  if (!data || !Array.isArray(data.levels) || !data.levels.length ||
      !data.levels.every(level => ["1","2","3","4"].includes(level))) return null;
  const {levels, indices, omitted, filters} = data;
  const validIndex = i => catalog.has(i);
  if (!Array.isArray(indices) || !indices.length || new Set(indices).size !== indices.length ||
      !indices.every(i => validIndex(i) && levels.includes(catalog.get(i).level)) ||
      !Array.isArray(omitted) || !omitted.every(validIndex) ||
      !Array.isArray(filters) || !filters.every(pair => Array.isArray(pair) &&
        typeof pair[0] === "string" && Array.isArray(pair[1]) && pair[1].every(v => typeof v === "string"))) return null;
  const previous = {};
  for (const key of ["time", "pair", "requirements"]) {
    const values = data.previous?.[key];
    if (Array.isArray(values) && values.every(v => typeof v === "string")) previous[key] = values;
  }
  return {levels, indices, previous, omitted:new Set(omitted), filters:new Map(filters.map(([key, values]) => [key, new Set(values)]))};
}

function decodeRound(data, catalog) {
  const settings = decode(data?.settings, catalog);
  if (!settings) return null;
  const {order, cursor, times} = data;
  // Never resume a corrupt shuffle containing duplicates or excluded cards.
  const cards = new Set(settings.indices);
  if (!Array.isArray(order) || order.length !== cards.size || !order.every(i => cards.delete(i)) ||
      !Number.isInteger(cursor) || cursor < 0 || cursor > order.length ||
      !times || typeof times !== "object" || Array.isArray(times)) return null;
  for (const [position, ms] of Object.entries(times)) {
    if (!Number.isInteger(+position) || +position < 1 || +position > order.length ||
        !Number.isFinite(ms) || ms < 0) return null;
    const entry = catalog.get(order[position - 1]);
    const limit = cardFor(entry, settings.filters).duration * 1000;
    // One existing card used to count down from 60s instead of 30s.
    if (entry.card.previousDuration && ms <= entry.card.previousDuration * 1000) {
      times[position] = Math.min(ms, limit);
    } else if (!(ms <= limit)) return null;
  }
  const name = typeof data.name === "string" ? data.name.slice(0, 18) : "";
  return {settings, order, cursor, times, name};
}

export function createRoundStore(catalog) {
  // Use the serialized snapshot as the revision, including for older saves.
  let snapshot;
  let pending;
  function changed() {
    const current = raw(roundKey);
    return current !== undefined && current !== snapshot;
  }
  function load() {
    pending = null;
    snapshot = raw(roundKey);
    return decodeRound(unpack(snapshot), catalog);
  }
  function save(round) {
    const next = pack(round && {...round, settings:encode(round.settings)});
    function commit() {
      if (pending !== commit || changed()) return "conflict";
      pending = null;
      if (next !== null || snapshot != null) write(roundKey, next);
      snapshot = next;
      return "saved";
    }
    pending = commit;
    return update(roundKey, commit);
  }
  function flush() {
    // The browser may freeze the page before an asynchronous lock is granted.
    // Only finish the latest pending write, using the same revision check.
    try { pending?.(); } catch { /* The page is already leaving. */ }
  }
  return {changed, load, save, flush};
}

export function loadDecks(catalog, text = raw(decksKey)) {
  const records = unpack(text);
  if (!Array.isArray(records)) return [];
  return records.flatMap(item => {
    const settings = decode(item?.settings, catalog);
    if (!settings || !Number.isSafeInteger(item.id) || typeof item.name !== "string" || !item.name.trim()) return [];
    return [{id:item.id, name:item.name, settings}];
  });
}

function encodeDeck(deck) {
  return {id:deck.id, name:deck.name, settings:encode(deck.settings)};
}

// A null replacement deletes the target. Compare the whole original deck so
// an editor opened before a rename/deletion cannot overwrite that change.
export function changeDeck(catalog, target, replacement) {
  return update(decksKey, () => {
    const text = raw(decksKey);
    if (text === undefined) return "unavailable";
    const decks = loadDecks(catalog, text);
    if (target) {
      const current = decks.find(deck => deck.id === target.id);
      if (!current || JSON.stringify(encodeDeck(current)) !== JSON.stringify(encodeDeck(target))) return "conflict";
    }
    const next = decks.filter(deck => deck.id !== target?.id);
    if (replacement) {
      if (next.some(deck => deck.name === replacement.name)) return "duplicate";
      let id = target?.id ?? Date.now();
      while (next.some(deck => deck.id === id)) id++;
      next.unshift({id, ...replacement});
    }
    write(decksKey, pack(next.length ? next.map(encodeDeck) : null));
    return "saved";
  });
}
