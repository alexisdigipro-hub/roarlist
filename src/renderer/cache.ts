// RoarList's memory on this device (Alex, 10 Dec 2026: "fast, smart, with memory"). One small IndexedDB store:
// the lists as they were last seen (so the page opens at once and catches up from the database behind it), the
// pictures already downloaded (their names never change, so a picture is fetched once per device) and what was
// typed but not saved yet (kept until the database has it, so a dropped connection loses nothing).
// Everything here is a copy: the database stays the truth, and a browser that refuses storage just runs without it.

const DB = 'roarlist-hub'
let dbp: Promise<IDBDatabase | null> | null = null

function db(): Promise<IDBDatabase | null> {
  if (!dbp) {
    dbp = new Promise((ok) => {
      try {
        const r = indexedDB.open(DB, 1)
        r.onupgradeneeded = () => { r.result.createObjectStore('kv') }
        r.onsuccess = () => ok(r.result)
        r.onerror = () => ok(null)
        r.onblocked = () => ok(null)
      } catch { ok(null) }
    })
  }
  return dbp
}

export async function idbGet<T>(key: string): Promise<T | undefined> {
  const d = await db()
  if (!d) return undefined
  return new Promise((ok) => {
    try {
      const r = d.transaction('kv').objectStore('kv').get(key)
      r.onsuccess = () => ok(r.result as T)
      r.onerror = () => ok(undefined)
    } catch { ok(undefined) }
  })
}

export async function idbSet(key: string, value: unknown): Promise<void> {
  const d = await db()
  if (!d) return
  return new Promise((ok) => {
    try {
      const tx = d.transaction('kv', 'readwrite')
      tx.objectStore('kv').put(value, key)
      tx.oncomplete = () => ok()
      tx.onerror = () => ok()
      tx.onabort = () => ok()
    } catch { ok() }
  })
}

export async function idbDel(key: string): Promise<void> {
  const d = await db()
  if (!d) return
  return new Promise((ok) => {
    try {
      const tx = d.transaction('kv', 'readwrite')
      tx.objectStore('kv').delete(key)
      tx.oncomplete = () => ok()
      tx.onerror = () => ok()
    } catch { ok() }
  })
}

// small things (what was typed, the scroll of each list) in localStorage: it is written at once, even as the tab closes
export const local = {
  get<T>(key: string, fallback: T): T {
    try { const v = localStorage.getItem(key); return v == null ? fallback : (JSON.parse(v) as T) } catch { return fallback }
  },
  set(key: string, value: unknown) {
    try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* full or private: memory is a bonus */ }
  },
  del(key: string) { try { localStorage.removeItem(key) } catch { /* private */ } },
  keys(prefix: string): string[] {
    const out: string[] = []
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k?.startsWith(prefix)) out.push(k) } } catch { /* private */ }
    return out
  },
}
