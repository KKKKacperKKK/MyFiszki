import { createClient } from '@libsql/client';

function toNumber(value) {
  return typeof value === 'bigint' ? Number(value) : value;
}

function normalizeRow(row) {
  return Object.fromEntries(Object.entries(row).map(([key, value]) => [key, toNumber(value)]));
}

function createQueries(executor) {
  const execute = async (sql, args) => {
    const result = await executor.execute({ sql, args });
    const rows = result.rows.map(normalizeRow);
    return {
      rows,
      changes: Number(result.rowsAffected),
      lastInsertRowid: result.lastInsertRowid === undefined ? undefined : Number(result.lastInsertRowid),
    };
  };

  return {
    get: async (sql, ...args) => (await execute(sql, args)).rows[0],
    all: async (sql, ...args) => (await execute(sql, args)).rows,
    run: async (sql, ...args) => {
      const result = await execute(sql, args);
      return { changes: result.changes, rows: result.rows, lastInsertRowid: result.lastInsertRowid };
    },
  };
}

/** Otwiera współdzielone połączenie z Turso i włącza klucze obce dla tego klienta. */
export async function openDatabase({ tursoDatabaseUrl, tursoAuthToken } = {}) {
  const url = tursoDatabaseUrl || process.env.TURSO_DATABASE_URL;
  const authToken = tursoAuthToken || process.env.TURSO_AUTH_TOKEN;
  if (!url || !authToken) {
    throw new Error('TURSO_DATABASE_URL and TURSO_AUTH_TOKEN must be configured.');
  }

  const client = createClient({ url, authToken });
  return connectLibsqlClient(client);
}

export async function connectLibsqlClient(client) {
  await client.execute('PRAGMA foreign_keys = ON');
  const queries = createQueries(client);

  return {
    driver: 'turso-libsql',
    ...queries,

    async transaction(fn) {
      const transaction = await client.transaction('write');
      try {
        const result = await fn(createQueries(transaction));
        await transaction.commit();
        return result;
      } catch (error) {
        try {
          await transaction.rollback();
        } catch (rollbackError) {
          throw new AggregateError([error, rollbackError], 'Database transaction and rollback both failed.');
        }
        throw error;
      } finally {
        await transaction.close();
      }
    },

    close: () => client.close(),
  };
}

/** Czy błąd to naruszenie ograniczenia UNIQUE. */
export const isUniqueViolation = (err) => {
  const code = err?.extendedCode || err?.code;
  return code === 'SQLITE_CONSTRAINT_UNIQUE' || code === 'SQLITE_CONSTRAINT_PRIMARYKEY';
};
