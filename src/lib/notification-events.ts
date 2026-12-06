// In-memory pub/sub for real-time notification pushes.
//
// Safe here for the same reason src/lib/login-rate-limit.ts's in-memory Map
// is: this app runs as a single long-lived Node process on Hostinger
// (`next start`, output: "standalone"), not serverless functions that spin
// up/down per request — so an EventEmitter living in module scope is seen
// by every request within that one process for the life of the server. If
// this app is ever moved behind multiple instances/a load balancer, this
// needs a shared pub/sub instead (e.g. Redis pub/sub) — same migration
// note as the rate limiter.
//
// This deliberately carries no notification *data* — only a "something
// changed for this user, go check" ping. See src/lib/prisma.ts for where
// pings are published (right after a Notification row is actually written),
// and src/app/api/notifications/stream/route.ts for where they're consumed.
// Pushing a signal instead of the real payload means there's nothing to get
// out of sync: the client re-fetches from the same /api/notifications/count
// and /api/notifications endpoints the existing 10s poll already uses, so
// it can never show a notification that isn't really in the database (e.g.
// if a surrounding transaction the create was part of later rolled back,
// the ping just triggers one harmless extra count check with no visible
// change).

import { EventEmitter } from "events";

const emitter = new EventEmitter();
// Default of 10 would log an EventEmitter warning once more than 10 tabs/
// users are subscribed at once — raise it well above any realistic number
// of concurrent open dashboard tabs for this team.
emitter.setMaxListeners(1000);

function channel(userId: string) {
  return `notify:${userId}`;
}

/** Called after a Notification row is actually committed for this user. */
export function pingUser(userId: string): void {
  emitter.emit(channel(userId), Date.now());
}

/**
 * Subscribes to pings for one user. Returns an unsubscribe function —
 * callers (the SSE route) MUST call it when the client disconnects, or the
 * listener (and the request's streaming response) leaks for the life of
 * the server process.
 */
export function subscribeUser(userId: string, onPing: () => void): () => void {
  const listener = () => onPing();
  emitter.on(channel(userId), listener);
  return () => emitter.off(channel(userId), listener);
}
