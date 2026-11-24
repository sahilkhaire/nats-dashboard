/**
 * Redis store: one hash per collection ("<prefix><collection>"), field = id, value = JSON.
 * Needs the optional `redis` package (npm install redis).
 */

export async function createRedisStore({ url, prefix = 'nats_dashboard:notify:' }) {
  if (!url) throw new Error('NOTIFY_REDIS_URL is required for the redis store')
  let mod
  try {
    mod = await import('redis')
  } catch {
    throw new Error('The redis store needs the "redis" package: run `npm install redis`')
  }
  const client = mod.createClient({ url })
  client.on('error', (err) => console.error('[notify] redis error:', err.message))
  await client.connect()
  const h = (name) => `${prefix}${name}`

  return {
    kind: 'redis',
    durable: true,
    async list(name) { return Object.values(await client.hGetAll(h(name))).map((v) => JSON.parse(v)) },
    async get(name, id) { const v = await client.hGet(h(name), String(id)); return v ? JSON.parse(v) : null },
    async put(name, id, doc) { await client.hSet(h(name), String(id), JSON.stringify(doc)) },
    async delete(name, id) { await client.hDel(h(name), String(id)) },
    async close() { await client.quit() },
  }
}
