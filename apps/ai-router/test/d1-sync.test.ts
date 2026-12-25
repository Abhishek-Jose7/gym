import { describe, expect, it } from "vitest";
import { pullRecordsFromD1, pushRecordsToD1, stripLocalOnlyFields } from "../src/d1-sync";

function createFakeD1() {
  const rows = new Map<
    string,
    { user_id: string; table_name: string; id: string; payload_json: string; updated_at: string; deleted_at: string | null }
  >();

  return {
    rows,
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          return {
            async run() {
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
            },
            async all() {
              const [user_id, since] = args as [string, string];
              const matched = Array.from(rows.values())
                .filter((r) => r.user_id === user_id && r.updated_at > since)
                .sort((a, b) => a.updated_at.localeCompare(b.updated_at));
              return { results: matched };
            },
          };
        },
      };
    },
  } as unknown as D1Database & { rows: Map<string, unknown> };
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
        // Older offline retry must NOT overwrite 10:00
        table: "workout_sets",
        id: "set-1",
        updated_at: "2026-06-15T09:55:00.000Z",
        data: { weight_kg: 70, reps: 8 },
      },
    ]);

    const pulled = await pullRecordsFromD1(db, "u1", null);
    expect(pulled.records).toHaveLength(1);
    expect(pulled.records[0].data.weight_kg).toBe(80);

    // Other user data is isolated
    const emptyOther = await pullRecordsFromD1(db, "u2", null);
    expect(emptyOther.records).toHaveLength(0);
  });
});
