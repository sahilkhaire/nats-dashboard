/**
 * NATS KV store: one bucket, keys "<collection>.<encoded id>".
 * Ids are hex-encoded so any id is a valid KV key token.
 */

const enc = (id) => Buffer.from(String(id), 'utf8').toString('hex')

export async function createNatsKvStore({ getConnection, bucket }) {
  const nc = await getConnection()
  const kv = await nc.jetstream().views.kv(bucket, { history: 1 })
  const codec = new TextEncoder()
  const decoder = new TextDecoder()
  const key = (name, id) => `${name}.${enc(id)}`

  return {
    kind: 'nats-kv',
    durable: true,
    async list(name) {
      const out = []
      const ids = []
      for await (const k of await kv.keys(`${name}.*`)) ids.push(k)
      for (const k of ids) {
        const e = await kv.get(k)
        if (e && e.operation === 'PUT' && e.value?.length) out.push(JSON.parse(decoder.decode(e.value)))
      }
      return out
    },
    async get(name, id) {
      const e = await kv.get(key(name, id))
      return e && e.operation === 'PUT' && e.value?.length ? JSON.parse(decoder.decode(e.value)) : null
    },
    async put(name, id, doc) { await kv.put(key(name, id), codec.encode(JSON.stringify(doc))) },
    async delete(name, id) { await kv.purge(key(name, id)) },
    async close() {},
  }
}
