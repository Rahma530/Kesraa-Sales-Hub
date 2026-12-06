import { isLoginLocked, recordFailedLogin, clearLoginAttempts } from "./login-rate-limit";

// This module keeps its counters in a plain in-memory Map at module scope
// (see the file's own comment on why that's safe for this app's single-
// process Hostinger deployment). That means state leaks between test
// cases unless each test uses its own unique username — so every test
// below gets a fresh key via a counter, instead of resetting shared state.
let keyCounter = 0;
function freshKey() {
  keyCounter += 1;
  return `test-user-${keyCounter}@example.com`;
}

describe("login-rate-limit", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("is not locked before any failed attempts", () => {
    const key = freshKey();
    expect(isLoginLocked(key)).toEqual({ locked: false });
  });

  it("stays unlocked for up to 4 failed attempts (MAX_ATTEMPTS - 1)", () => {
    const key = freshKey();
    for (let i = 0; i < 4; i++) {
      recordFailedLogin(key);
    }
    expect(isLoginLocked(key)).toEqual({ locked: false });
  });

  it("locks the account on the 5th failed attempt (MAX_ATTEMPTS)", () => {
    const key = freshKey();
    for (let i = 0; i < 5; i++) {
      recordFailedLogin(key);
    }
    const result = isLoginLocked(key);
    expect(result.locked).toBe(true);
    expect(result.retryAfterMs).toBeGreaterThan(0);
  });

  it("is case-insensitive on the key (username)", () => {
    const base = freshKey();
    for (let i = 0; i < 5; i++) {
      recordFailedLogin(base.toUpperCase());
    }
    expect(isLoginLocked(base.toLowerCase())).toMatchObject({ locked: true });
  });

  it("unlocks automatically once the lockout window passes", () => {
    const key = freshKey();
    for (let i = 0; i < 5; i++) {
      recordFailedLogin(key);
    }
    expect(isLoginLocked(key).locked).toBe(true);

    // Lockout is 15 minutes — advance just past it.
    jest.advanceTimersByTime(15 * 60 * 1000 + 1);

    expect(isLoginLocked(key)).toEqual({ locked: false });
  });

  it("resets the failure count once the 15-minute accumulation window passes", () => {
    const key = freshKey();
    // 4 failures (one short of locking)...
    for (let i = 0; i < 4; i++) {
      recordFailedLogin(key);
    }
    // ...then the accumulation window expires before a 5th attempt.
    jest.advanceTimersByTime(15 * 60 * 1000 + 1);
    recordFailedLogin(key);

    // This should count as attempt #1 of a new window, not #5 — so still
    // unlocked.
    expect(isLoginLocked(key).locked).toBe(false);
  });

  it("clearLoginAttempts immediately lifts a lock (e.g. after a successful login)", () => {
    const key = freshKey();
    for (let i = 0; i < 5; i++) {
      recordFailedLogin(key);
    }
    expect(isLoginLocked(key).locked).toBe(true);

    clearLoginAttempts(key);

    expect(isLoginLocked(key)).toEqual({ locked: false });
  });
});
