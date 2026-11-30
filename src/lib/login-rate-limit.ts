// In-memory login rate limiter.
//
// Safe here because this app runs as a single long-lived Node process
// (`next start`, output: "standalone") on Hostinger — not on serverless
// functions that spin up/down per request. A Map in module scope persists
// across requests for the life of that one process, so this needs no
// database table or migration.
//
// Keyed by username (not IP): the main risk we're defending against is
// someone repeatedly guessing a password for one known account, and the
// NextAuth v4 CredentialsProvider's `authorize` doesn't reliably expose the
// caller's IP in the App Router. If this ever moves to multiple instances
// behind a load balancer, this should move to a DB-backed check instead
// (same pattern as `SystemCheckState`).

const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000; // 15 minutes to accumulate failures
const LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes locked out once tripped

type Entry = {
  count: number;
  firstAttemptAt: number;
  lockedUntil?: number;
};

const attempts = new Map<string, Entry>();

// Prevent unbounded growth from attempts against usernames that don't exist.
const MAX_TRACKED_KEYS = 5000;

function pruneIfNeeded() {
  if (attempts.size <= MAX_TRACKED_KEYS) return;
  const now = Date.now();
  for (const [key, entry] of attempts) {
    const expired =
      (entry.lockedUntil && entry.lockedUntil < now) ||
      (!entry.lockedUntil && now - entry.firstAttemptAt > WINDOW_MS);
    if (expired) attempts.delete(key);
  }
}

export function isLoginLocked(key: string): { locked: boolean; retryAfterMs?: number } {
  const entry = attempts.get(key.toLowerCase());
  if (!entry?.lockedUntil) return { locked: false };

  const now = Date.now();
  if (entry.lockedUntil > now) {
    return { locked: true, retryAfterMs: entry.lockedUntil - now };
  }

  // Lockout expired — clear it so the next attempt starts fresh.
  attempts.delete(key.toLowerCase());
  return { locked: false };
}

export function recordFailedLogin(key: string): void {
  const normalized = key.toLowerCase();
  const now = Date.now();
  const entry = attempts.get(normalized);

  if (!entry || now - entry.firstAttemptAt > WINDOW_MS) {
    attempts.set(normalized, { count: 1, firstAttemptAt: now });
    pruneIfNeeded();
    return;
  }

  entry.count += 1;
  if (entry.count >= MAX_ATTEMPTS) {
    entry.lockedUntil = now + LOCKOUT_MS;
  }
}

export function clearLoginAttempts(key: string): void {
  attempts.delete(key.toLowerCase());
}
