const { PrismaClient } = require('@prisma/client');

const globalForPrisma = globalThis;

function resolveDatasourceUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return undefined;
  try {
    const parsed = new URL(rawUrl);
    const isPgBouncer =
      parsed.searchParams.get('pgbouncer') === 'true' || parsed.port === '6543';
    if (!isPgBouncer) return rawUrl;

    const minLimit = process.env.VERCEL ? 5 : 10;
    const configured = Number(
      process.env.PRISMA_CONNECTION_LIMIT || parsed.searchParams.get('connection_limit')
    );
    if (!Number.isFinite(configured) || configured < minLimit) {
      parsed.searchParams.set('connection_limit', String(minLimit));
    }

    const poolTimeout = Number(parsed.searchParams.get('pool_timeout'));
    if (!Number.isFinite(poolTimeout) || poolTimeout < 20) {
      parsed.searchParams.set('pool_timeout', '20');
    }

    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

const datasourceUrl = resolveDatasourceUrl(process.env.DATABASE_URL);

const prisma =
  globalForPrisma.__quecomemosPrisma ||
  new PrismaClient({
    ...(datasourceUrl ? { datasources: { db: { url: datasourceUrl } } } : {}),
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.__quecomemosPrisma = prisma;
}

module.exports = prisma;
