import { PrismaClient } from "@prisma/client";
import { pingUser } from "@/lib/notification-events";

type ExtendedPrismaClient = ReturnType<typeof createPrismaClient>;

const globalForPrisma = globalThis as unknown as { prisma?: ExtendedPrismaClient };

function createPrismaClient() {
  const client = new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

  // Single choke point for "a notification was written, push a real-time
  // ping" — instead of hand-adding that call at every one of the ~10
  // existing prisma.notification.create()/createMany() call sites spread
  // across the app (and every future one someone adds). This only fires
  // after the write actually happens (`await query(args)` has resolved),
  // never before, so a ping is only ever sent for data that's really in
  // the database — see src/lib/notification-events.ts for why a ping
  // carries no payload, which is what keeps this safe even for the rare
  // case this create was one statement inside a larger $transaction([...])
  // array that could still fail on a *later* statement.
  return client.$extends({
    query: {
      notification: {
        // No explicit parameter type here on purpose: Prisma's `$extends`
        // infers `args`/`query`'s real types contextually from the method
        // name ("create"/"createMany") against the generated client, per
        // Prisma's own documented pattern for typing query extensions
        // (https://www.prisma.io/docs/orm/prisma-client/client-extensions/query#typing-queries).
        // This sandbox's local Prisma client is a stub (binaries.prisma.sh
        // is blocked in this dev environment — see the comment below on
        // why), so that inference can't be verified locally, but CI
        // regenerates a real client and checks it there.
        async create({ args, query }) {
          const result = await query(args);
          // `userId` is a required column, but Prisma's generated result
          // type for an extended query is generic over the `select`/
          // `include` the caller passed, so it's only ever provably
          // present here when it was actually selected — guard instead of
          // assuming, since a future call site could narrow its select.
          if (result.userId) pingUser(result.userId);
          return result;
        },
        async createMany({ args, query }) {
          const result = await query(args);
          // createMany only returns a row count, not the created rows, so
          // userId has to come from the input instead of the result (unlike
          // create() above). Cast past the generated Checked/Unchecked
          // input-type union — every real call site in this app passes
          // userId directly (not a nested `user: { connect }`), so this
          // matches what's actually on args.data at runtime either way.
          const rows = (Array.isArray(args.data) ? args.data : [args.data]) as Array<{
            userId?: string;
          }>;
          const userIds = new Set(rows.map((r) => r.userId).filter(Boolean));
          for (const userId of userIds) pingUser(userId as string);
          return result;
        },
      },
    },
  });
}

// IMPORTANT: PrismaClient is constructed lazily, on first actual use —
// not here at module load time. Next.js's "Collecting page data" build
// step imports every API route module just to inspect its exports, which
// would otherwise construct PrismaClient (and start its native query
// engine's internal thread pool) during the build itself. That crashed on
// Hostinger's build container, which enforces a very low OS thread/process
// limit ("OS can't spawn worker thread: Resource temporarily unavailable").
//
// Deferring construction to first property access means the build never
// touches the real engine, so we can safely use Prisma's default "library"
// engine (the officially recommended, best-supported option) instead of
// the "binary" engine — which runs as a separate long-lived background
// process, something Hostinger's managed Web App hosting does not support
// (confirmed via support: no persistent background workers of any kind).
//
// Every existing call site (`prisma.user.findMany(...)` etc.) keeps
// working unchanged — the Proxy forwards property access to the real
// client once it exists.
export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, prop, _receiver) {
    if (!globalForPrisma.prisma) {
      globalForPrisma.prisma = createPrismaClient();
    }
    const client = globalForPrisma.prisma as unknown as Record<string | symbol, unknown>;
    const value = client[prop];
    return typeof value === "function" ? value.bind(client) : value;
  },
});
