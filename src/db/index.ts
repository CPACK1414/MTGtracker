import { Pool, neonConfig } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import * as schema from "./schema";

// Points the driver at a throwaway local database for testing, so trying
// things out never touches real games. Unset everywhere else.
if (process.env.LOCAL_DB_WS_PROXY) {
  neonConfig.wsProxy = () => process.env.LOCAL_DB_WS_PROXY!;
  neonConfig.useSecureWebSocket = false;
  neonConfig.pipelineTLS = false;
  neonConfig.pipelineConnect = false;
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL! });

export const db = drizzle(pool, { schema });
