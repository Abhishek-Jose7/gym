import { describe, expect, it } from "vitest";
import { pullRecordsFromD1, pushRecordsToD1, stripLocalOnlyFields } from "../src/d1-sync";

type SyncRow = {
  user_id: string;
  table_name: string;
  id: string;
  payload_json: string;
  updated_at: string;
  deleted_at: string | null;
};

function createFakeD1() {
  const rows = new Map<string, SyncRow>();
  const batchSizes: number[] = [];

  const execStmt = (sql: string, args: unknown[]) => {
    if (sql.includes("INSERT INTO sync_records")) {
      const [user_id, table_name, id, payload_json, updated_at, deleted_at] = args as [
        string,
        string,
        string,
        string,
        string,
        string | null,
      ];
      const key = `${user_id}:${table_name}:${id}`;
      const existing = rows.get(key);
      if (!existing || updated_at >= existing.updated_at) {
        rows.set(key, { user_id, table_name, id, payload_json, updated_at, deleted_at });
      }
    }
    return { success: true };
  };

  return {
    rows,
    batchSizes,
    async batch(stmts: Array<{ _exec: () => unknown }>) {
      batchSizes.push(stmts.length);
      return stmts.map((s) => s._exec());
    },
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          return {
            _exec: () => execStmt(sql, args),
            async run() {
              return execStmt(sql, args);
            },
            async all() {
              const hasComposite = sql.includes("OR (updated_at = ?2");
              const cmp = (a: SyncRow, b: SyncRow) =>
                a.updated_at.localeCompare(b.updated_at) ||
                a.table_name.localeCompare(b.table_name) ||
                a.id.localeCompare(b.id);

              if (hasComposite) {
                const [user_id, since, sinceTable, sinceId, limit] = args as [
                  string,
                  string,
                  string,
                  string,
                  number,
                ];
                const matched = Array.from(rows.values())
                  .filter(
                    (r) =>
                      r.user_id === user_id &&
                      (r.updated_at > since ||
                        (r.updated_at === since &&
                          (r.table_name > sinceTable || (r.table_name === sinceTable && r.id > sinceId))))
                  )
                  .sort(cmp)
                  .slice(0, limit);
                return { results: matched };
              }

              const [user_id, since, limit] = args as [string, string, number];
              const matched = Array.from(rows.values())
                .filter((r) => r.user_id === user_id && r.updated_at > since)
                .sort(cmp)
                .slice(0, limit);
              return { results: matched };
            },
          };
        },
      };
    },
  } as unknown as D1Database & { rows: Map<string, SyncRow>; batchSizes: number[] };
}

describe("Zero-Pause Cloudflare D1 Sync Backend", () => {
  it("strips strictly local-only fields before persisting to D1", () => {
    const cleaned = stripLocalOnlyFields({
      id: "b1",
      weight_kg: 80,
      encrypted_photo_key: "vault-secret",
      local_thumb_blob_key: "blob-1",
      local_icon_blob_key: "icon-1",
      sync_status: "pending",
    });
    expect(cleaned.encrypted_photo_key).toBeUndefined();
    expect(cleaned.local_thumb_blob_key).toBeUndefined();
    expect(cleaned.local_icon_blob_key).toBeUndefined();
    expect(cleaned.sync_status).toBeUndefined();
    expect(cleaned.weight_kg).toBe(80);
  });

  it("enforces LWW on conflicting offline writes and supports incremental pull", async () => {
    const db = createFakeD1();
    await pushRecordsToD1(db, "u1", [
      {
        table: "workout_sets",
        id: "set-1",
        updated_at: "2026-06-15T10:00:00.000Z",
        data: { weight_kg: 80, reps: 10 },
      },
      {
        table: "workout_sets",
        id: "set-1",
        updated_at: "2026-06-15T09:55:00.000Z",
        data: { weight_kg: 70, reps: 8 },
      },
    ]);

    const pulled = await pullRecordsFromD1(db, "u1", null);
    expect(pulled.records).toHaveLength(1);
    expect(pulled.records[0].data.weight_kg).toBe(80);
    expect(pulled.has_more).toBe(false);
    expect(pulled.next_cursor).toBeNull();

    const emptyOther = await pullRecordsFromD1(db, "u2", null);
    expect(emptyOther.records).toHaveLength(0);
  });

  it("batches writes in chunks of 50 and paginates tied timestamps with zero gaps", async () => {
    const db = createFakeD1();
    const sharedTs = "2026-12-29T10:00:00.000Z";
    const input = Array.from({ length: 65 }, (_, i) => ({
      table: "workout_sets" as const,
      id: `set-${String(i).padStart(3, "0")}`,
      updated_at: sharedTs,
      data: { reps: i },
    }));

    const pushRes = await pushRecordsToD1(db, "u1", input);
    expect(pushRes.accepted).toBe(65);
    expect(db.batchSizes).toEqual([50, 15]);

    const collected = new Set<string>();
    let since: string | null = null;
    let cursor: { table?: string; id?: string } | undefined;
    let pages = 0;

    while (pages < 10) {
      pages++;
      const page = await pullRecordsFromD1(db, "u1", since, cursor, 20);
      for (const r of page.records) collected.add(r.id);
      if (!page.has_more || !page.next_cursor) break;
      since = page.next_cursor.since;
      cursor = { table: page.next_cursor.since_table, id: page.next_cursor.since_id };
    }

    expect(pages).toBe(4);
    expect(collected.size).toBe(65);
  });
});
