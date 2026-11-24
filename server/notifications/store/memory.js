/**
 * In-memory store. Everything is lost when the process restarts.
 */

export function createMemoryStore() {
  const cols = new Map()
  const col = (name) => {
    if (!cols.has(name)) cols.set(name, new Map())
    return cols.get(name)
  }
  return {
    kind: 'memory',
    durable: false,
    async list(name) { return [...col(name).values()].map(clone) },
    async get(name, id) { const d = col(name).get(id); return d ? clone(d) : null },
    async put(name, id, doc) { col(name).set(id, clone(doc)) },
    async delete(name, id) { col(name).delete(id) },
    async close() {},
  }
}

export function clone(doc) {
  return doc == null ? doc : JSON.parse(JSON.stringify(doc))
}
