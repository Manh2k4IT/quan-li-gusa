import { PrismaClient } from '@/generated/prisma/client';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';

const databaseUrl = process.env.DATABASE_URL ?? (
  process.env.NODE_ENV === 'production'
    ? (() => { throw new Error('DATABASE_URL is required in production.'); })()
    : 'file:./dev.db'
);

const adapter = new PrismaBetterSqlite3({
  url: databaseUrl,
});

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  prismaClass: typeof PrismaClient | undefined;
};

// The dev server keeps one client across reloads, but not one made before `prisma generate` changed the schema.
const cached = globalForPrisma.prismaClass === PrismaClient ? globalForPrisma.prisma : undefined;

export const prisma =
  cached ??
  new PrismaClient({
    adapter,
    log: ['error', 'warn'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
  globalForPrisma.prismaClass = PrismaClient;
}
