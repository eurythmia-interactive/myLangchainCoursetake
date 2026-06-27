import path from "node:path";
import { DataSource } from "typeorm";
import { SqlDatabase } from "@langchain/classic/sql_db";

type GlobalCache = typeof globalThis & {
  __dbPromise?: Promise<SqlDatabase>;
};
const g = globalThis as GlobalCache;

export async function getDb(): Promise<SqlDatabase> {
  if (g.__dbPromise) return g.__dbPromise;
  g.__dbPromise = (async () => {
    const ds = new DataSource({
      type: "sqlite",
      database: path.join(process.cwd(), "Chinook.db"),
    });
    await ds.initialize();
    return SqlDatabase.fromDataSourceParams({ appDataSource: ds });
  })();
  return g.__dbPromise;
}

export async function getSchema(): Promise<string> {
  return (await getDb()).getTableInfo();
}
