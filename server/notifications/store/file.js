/**
 * JSON-file store: one file per collection in `dir`.
 * Data is cached in memory; every change rewrites that collection's file atomically
 * (write to a temp file, then rename), one write at a time per collection.
 */

import { mkdir, readFile, rename, writeFile } from 'fs/promises'
import { join } from 'path'
import { clone } from './memory.js'

const SAFE_COLLECTION = /^[a-z][a-z0-9_-]*$/

export async function createFileStore({ dir }) {
  if (!dir) throw new Error('NOTIFY_DATA_DIR is required for the file store')
  await mkdir(dir, { recursive: true })
  const cache = new Map()
  const queues = new Map()

  const pathOf = (name) => {
    if (!SAFE_COLLECTION.test(name)) throw new Error(`Invalid collection name: ${name}`)
    return join(dir, `${name}.json`)
  }

  async function load(name) {
    if (cache.has(name)) return cache.get(name)
    let docs = {}
    try {
      docs = JSON.parse(await readFile(pathOf(name), 'utf8')) || {}
    } catch (err) {
      if (err.code !== 'ENOENT') throw new Error(`Cannot read ${pathOf(name)}: ${err.message}`)
    }
    const map = new Map(Object.entries(docs))
    cache.set(name, map)
    return map
  }

  function persist(name) {
    const prev = queues.get(name) || Promise.resolve()
    const next = prev.catch(() => {}).then(async () => {
      const file = pathOf(name)
      const tmp = `${file}.${process.pid}.tmp`
      await writeFile(tmp, JSON.stringify(Object.fromEntries(cache.get(name)), null, 2))
      await rename(tmp, file)
    })
    queues.set(name, next)
    return next
  }

  return {
    kind: 'file',
    durable: true,
    async list(name) { return [...(await load(name)).values()].map(clone) },
    async get(name, id) { const d = (await load(name)).get(id); return d ? clone(d) : null },
    async put(name, id, doc) { (await load(name)).set(id, clone(doc)); await persist(name) },
    async delete(name, id) {
      const map = await load(name)
      if (map.delete(id)) await persist(name)
    },
    async close() { await Promise.allSettled([...queues.values()]) },
  }
}
