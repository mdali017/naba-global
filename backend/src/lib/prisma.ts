import { PrismaPg } from "@prisma/adapter-pg";
import { databaseSchema, readDatabaseUrl } from "../config/database-url.js";
import { env } from "../config/env.js";
import { Prisma, PrismaClient } from "../generated/prisma/client.js";

const { pool } = readDatabaseUrl(env.DATABASE_URL, env.DATABASE_CA_CERT);

export const prisma = new PrismaClient({
  adapter: new PrismaPg(
    {
      ...pool,
      max: env.DATABASE_POOL_MAX,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
      // Prisma sends times in UTC without saying so. A server that is set to Dhaka time, like most
      // computers here, would otherwise store every one of them six hours off.
      onConnect: async (client) => {
        await client.query("SET TIME ZONE 'UTC'");
      },
    },
    { schema: databaseSchema },
  ),
  // The defaults (2 s to start, 5 s to finish) are too tight for a database in a distant region.
  transactionOptions: { maxWait: 10_000, timeout: 20_000 },
});

/** The client, or the transaction the caller is already in. */
export type Db = Prisma.TransactionClient;

const failedWith = (code: string) => (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;

export const isUniqueViolation = failedWith("P2002");
export const isForeignKeyViolation = failedWith("P2003");
