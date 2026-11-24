/**
 * PostgreSQL store: a single table notify_docs(col, id, doc jsonb), created on start.
 * Needs the optional `pg` package (npm install pg).
 */

export async function createPostgresStore({ url, table = 'notify_docs' }) {
  if (!url) throw new Error('NOTIFY_POSTGRES_URL is required for the postgres store')
  if (!/^[a-z_][a-z0-9_]*$/i.test(table)) throw new Error('Invalid table name')
  let pg
  try {
    pg = (await import('pg')).default
  } catch {
    throw new Error('The postgres store needs the "pg" package: run `npm install pg`')
  }
  const pool = new pg.Pool({ connectionString: url, max: 4 })
  await pool.query(`CREATE TABLE IF NOT EXISTS ${table} (
    col text NOT NULL,
    id text NOT NULL,
    doc jsonb NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (col, id)
  )`)

  return {
    kind: 'postgres',
    durable: true,
    async list(name) {
      const { rows } = await pool.query(`SELECT doc FROM ${table} WHERE col = $1`, [name])
      return rows.map((r) => r.doc)
    },
    async get(name, id) {
      const { rows } = await pool.query(`SELECT doc FROM ${table} WHERE col = $1 AND id = $2`, [name, String(id)])
      return rows[0]?.doc ?? null
    },
    async put(name, id, doc) {
      await pool.query(
        `INSERT INTO ${table} (col, id, doc) VALUES ($1, $2, $3)
         ON CONFLICT (col, id) DO UPDATE SET doc = EXCLUDED.doc, updated_at = now()`,
        [name, String(id), JSON.stringify(doc)],
      )
    },
    async delete(name, id) { await pool.query(`DELETE FROM ${table} WHERE col = $1 AND id = $2`, [name, String(id)]) },
    async close() { await pool.end() },
  }
}
