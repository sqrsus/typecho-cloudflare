import type { Database } from "./database";

export interface UserRecord {
  uid: number;
  name: string;
  password: string;
  mail: string;
  url: string;
  screenName: string;
  created: number;
  activated: number;
  logged: number;
  group: string;
  authCode: string;
  sessionVersion: number;
}

const USER_COLUMNS = `uid, name, password, mail, url, screenName, created, activated, logged, "group", authCode, sessionVersion`;

export interface CreateAdminInput {
  name: string;
  passwordHash: string;
  mail: string;
  url: string;
  now: number;
}

export class UsersRepository {
  constructor(private readonly db: Database) {}

  count(): number {
    const row = this.db.one<{ count: number }>("SELECT COUNT(*) AS count FROM typecho_users");
    return row?.count ?? 0;
  }

  findByUid(uid: number): UserRecord | undefined {
    return this.db.one<UserRecord>(`SELECT ${USER_COLUMNS} FROM typecho_users WHERE uid = ? LIMIT 1`, uid);
  }

  findForLogin(login: string): UserRecord | undefined {
    const byName = this.db.one<UserRecord>(
      `SELECT ${USER_COLUMNS} FROM typecho_users WHERE name = ? LIMIT 1`,
      login,
    );
    if (byName || !login.includes("@")) {
      return byName;
    }
    return this.db.one<UserRecord>(
      `SELECT ${USER_COLUMNS} FROM typecho_users WHERE mail = ? LIMIT 1`,
      login,
    );
  }

  createAdmin(input: CreateAdminInput): number {
    this.db.run(
      `INSERT INTO typecho_users
        (name, password, mail, url, screenName, created, activated, logged, "group", authCode, sessionVersion)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'administrator', '', 0)`,
      input.name,
      input.passwordHash,
      input.mail,
      input.url,
      input.name,
      input.now,
      input.now,
      input.now,
    );
    const row = this.db.one<{ uid: number }>("SELECT last_insert_rowid() AS uid");
    if (!row) {
      throw new Error("Failed to read inserted admin uid");
    }
    return row.uid;
  }

  findFirstAdmin(): UserRecord | undefined {
    return this.db.one<UserRecord>(
      `SELECT ${USER_COLUMNS} FROM typecho_users ORDER BY uid ASC LIMIT 1`,
    );
  }

  bumpSessionVersion(uid: number): number {
    this.db.run("UPDATE typecho_users SET sessionVersion = sessionVersion + 1 WHERE uid = ?", uid);
    const row = this.db.one<{ sessionVersion: number }>(
      "SELECT sessionVersion FROM typecho_users WHERE uid = ?",
      uid,
    );
    return row?.sessionVersion ?? 0;
  }

  updatePassword(uid: number, passwordHash: string): number {
    this.db.run(
      "UPDATE typecho_users SET password = ?, sessionVersion = sessionVersion + 1 WHERE uid = ?",
      passwordHash,
      uid,
    );
    const row = this.db.one<{ sessionVersion: number }>(
      "SELECT sessionVersion FROM typecho_users WHERE uid = ?",
      uid,
    );
    return row?.sessionVersion ?? 0;
  }

  updateProfile(uid: number, input: { mail?: string; screenName?: string; url?: string }): void {
    const existing = this.findByUid(uid);
    if (!existing) return;
    this.db.run(
      "UPDATE typecho_users SET mail = ?, screenName = ?, url = ? WHERE uid = ?",
      input.mail ?? existing.mail,
      input.screenName ?? existing.screenName,
      input.url ?? existing.url,
      uid,
    );
  }

  updateLogin(uid: number, now: number, authCode = ""): void {
    this.db.run(
      "UPDATE typecho_users SET logged = ?, authCode = ? WHERE uid = ?",
      now,
      authCode,
      uid,
    );
  }
}
