import type { Database } from "./database";

export type FieldType = "str" | "int" | "float" | "json";

export interface FieldRecord {
  cid: number;
  name: string;
  type: FieldType;
  str_value: string | null;
  int_value: number;
  float_value: number;
}

export type FieldValue = string | number | boolean | null | Record<string, unknown> | unknown[];

export class FieldsRepository {
  constructor(private readonly db: Database) {}

  list(cid: number): FieldRecord[] {
    return this.db.all<FieldRecord>(
      `SELECT cid, name, type, str_value, int_value, float_value
         FROM typecho_fields WHERE cid = ? ORDER BY name ASC`,
      cid,
    );
  }

  values(cid: number): Record<string, FieldValue> {
    const output: Record<string, FieldValue> = {};
    for (const field of this.list(cid)) {
      output[field.name] = this.decode(field);
    }
    return output;
  }

  decode(field: FieldRecord): FieldValue {
    switch (field.type) {
      case "int":
        return field.int_value;
      case "float":
        return field.float_value;
      case "json": {
        if (!field.str_value) return null;
        try {
          return JSON.parse(field.str_value) as FieldValue;
        } catch {
          return null;
        }
      }
      default:
        return field.str_value ?? "";
    }
  }

  set(cid: number, name: string, type: FieldType, value: unknown): void {
    if (!/^[_a-z][_a-z0-9]*$/i.test(name)) return;
    if (!["str", "int", "float", "json"].includes(type)) return;
    const strValue =
      type === "str" ? String(value ?? "") : type === "json" ? JSON.stringify(value ?? null) : null;
    const intValue = type === "int" ? Math.trunc(Number(value) || 0) : 0;
    const floatValue = type === "float" ? Number(value) || 0 : 0;
    this.db.run(
      `INSERT INTO typecho_fields (cid, name, type, str_value, int_value, float_value)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(cid, name) DO UPDATE SET
         type = excluded.type,
         str_value = excluded.str_value,
         int_value = excluded.int_value,
         float_value = excluded.float_value`,
      cid,
      name,
      type,
      strValue,
      intValue,
      floatValue,
    );
  }

  replaceAll(cid: number, fields: Record<string, unknown>): void {
    this.db.run("DELETE FROM typecho_fields WHERE cid = ?", cid);
    for (const [rawName, rawValue] of Object.entries(fields)) {
      const match = /^(str|int|float|json):(.+)$/.exec(rawName);
      const type = (match?.[1] ?? "str") as FieldType;
      const name = match?.[2] ?? rawName;
      this.set(cid, name, type, rawValue);
    }
  }

  deleteAll(cid: number): void {
    this.db.run("DELETE FROM typecho_fields WHERE cid = ?", cid);
  }
}
