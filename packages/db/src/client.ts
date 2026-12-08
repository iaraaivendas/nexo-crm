import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema/index.ts";

export type Schema = typeof schema;
export type Db = NodePgDatabase<Schema> & { $client: pg.Pool };

export type CreateDbOptions = {
  max?: number;
  /** Erro numa conexão ociosa (Postgres reiniciou, rede caiu). Sem ouvinte, o Node derruba o processo. */
  onError?: (error: Error) => void;
};

export function createDb(url: string, options: CreateDbOptions = {}): Db {
  const pool = new pg.Pool({ connectionString: url, max: options.max ?? 10 });
  pool.on(
    "error",
    options.onError ?? ((error) => console.error("[db] erro em conexão ociosa:", error.message)),
  );
  return drizzle({ client: pool, schema });
}
