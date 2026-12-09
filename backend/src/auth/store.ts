export interface UserRecord {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
}

export interface SessionRecord {
  user: UserRecord;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
}

/** Everything the login logic needs from the database. Postgres implements it. */
export interface Store {
  findUserByEmail(email: string): Promise<UserRecord | null>;
  /** Throws EmailTakenError when the email already has an account. */
  createUser(input: { name: string; email: string; passwordHash: string }): Promise<UserRecord>;
  createSession(input: { tokenHash: Buffer; userId: string; expiresAt: Date }): Promise<void>;
  /** Only returns sessions that have not expired. */
  findSession(tokenHash: Buffer): Promise<SessionRecord | null>;
  touchSession(tokenHash: Buffer, expiresAt: Date): Promise<void>;
  deleteSession(tokenHash: Buffer): Promise<void>;
  deleteExpiredSessions(): Promise<number>;
}
