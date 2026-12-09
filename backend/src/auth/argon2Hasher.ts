import { hash, verify } from '@node-rs/argon2';
import type { PasswordHasher } from './authService.js';

// Argon2id with the minimum settings OWASP recommends: 19 MiB of memory, 2 passes, 1 thread.
// The number 2 is how this library names Argon2id.
const OPTIONS = { algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1 };

export const argon2Hasher: PasswordHasher = {
  hash: (password) => hash(password, OPTIONS),
  async verify(hashed, password) {
    try {
      return await verify(hashed, password);
    } catch {
      // A malformed hash is a failed check, not a crash.
      return false;
    }
  },
};
