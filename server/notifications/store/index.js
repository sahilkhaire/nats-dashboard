/**
 * Picks the notification store from NOTIFY_STORE:
 *   nats-kv (default) | memory | file | redis | postgres
 */

import { createMemoryStore } from './memory.js'
import { createFileStore } from './file.js'
import { createNatsKvStore } from './natskv.js'
import { createRedisStore } from './redis.js'
import { createPostgresStore } from './postgres.js'

export const STORE_KINDS = ['memory', 'file', 'nats-kv', 'redis', 'postgres']

/**
 * @param {object} env — usually process.env
 * @param {{ getConnection: () => Promise<import('nats').NatsConnection> }} deps — used by nats-kv
 */
export async function createStore(env, { getConnection } = {}) {
  const kind = String(env.NOTIFY_STORE || 'nats-kv').toLowerCase()
  switch (kind) {
    case 'memory':
      return createMemoryStore()
    case 'file':
      return createFileStore({ dir: env.NOTIFY_DATA_DIR || './data/notifications' })
    case 'nats-kv':
    case 'kv':
      if (!getConnection) throw new Error('nats-kv store needs a configured NATS connection')
      return createNatsKvStore({ getConnection, bucket: env.NOTIFY_KV_BUCKET || 'nats_dashboard_notify' })
    case 'redis':
      return createRedisStore({ url: env.NOTIFY_REDIS_URL })
    case 'postgres':
    case 'postgresql':
      return createPostgresStore({ url: env.NOTIFY_POSTGRES_URL })
    default:
      throw new Error(`Unknown NOTIFY_STORE "${kind}". Use one of: ${STORE_KINDS.join(', ')}`)
  }
}
