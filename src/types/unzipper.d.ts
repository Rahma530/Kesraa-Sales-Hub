// Minimal hand-written types for the `unzipper` package, covering only the
// random-access `Open.buffer` API this project actually uses.
//
// @types/unzipper on npm is pinned to the old 0.10.x line and doesn't match
// our installed 0.12.x (which we require for a Zip Slip security fix — see
// the "unzipper" entry in package.json's "overrides"). Declaring our own
// narrow surface here is more honest than pulling in a stale third-party
// .d.ts that could silently claim a shape the real package doesn't have.
declare module "unzipper" {
  import type { Readable } from "stream";

  export interface Entry {
    path: string;
    stream(password?: string): Readable;
    buffer(password?: string): Promise<Buffer>;
  }

  export interface CentralDirectory {
    files: Entry[];
  }

  export const Open: {
    buffer(buffer: Buffer): Promise<CentralDirectory>;
  };
}
