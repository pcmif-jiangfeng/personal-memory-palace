import type { DatabaseSync } from "node:sqlite";
import { auditLogSchemaSql } from "./audit-log-schema.ts";
import { inviteLinkSchemaSql } from "./invite-link-schema.ts";
import { museumMembershipSchemaSql } from "./museum-membership-schema.ts";
import { withTransaction } from "./transaction.ts";
import { photoStorageUsageSchemaSql } from "./photo-storage-quota.ts";
import { museumNotificationSchemaSql } from "./museum-notifications.ts";
import { supportAccessSchemaSql } from "./platform-admin-support.ts";
import { museumPermanentDeletionSchemaSql } from "./museum-permanent-deletion.ts";
import { emailCodeSchemaSql } from "./email-code-schema.ts";
import { emailInviteSchemaSql } from "./email-invite-schema.ts";
import { ownerTransferRequestSchemaSql } from "./owner-transfer-request-schema.ts";

type Migration = {
  version: number;
  migrate: (database: DatabaseSync) => void;
};

function hasColumn(database: DatabaseSync, table: string, column: string): boolean {
  return (database.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).some(
    (entry) => entry.name === column,
  );
}

function ensureMuseumVisitToken(database: DatabaseSync) {
  if (!hasColumn(database, "museums", "id")) return;
  if (!hasColumn(database, "museums", "visit_token"))
    database.exec("ALTER TABLE museums ADD COLUMN visit_token TEXT");
  database.exec("CREATE UNIQUE INDEX IF NOT EXISTS museums_visit_token_unique ON museums(visit_token) WHERE visit_token IS NOT NULL");
}

const migrations: readonly Migration[] = [
  {
    version: 1,
    migrate(database) {
      if (!hasColumn(database, "memory_images", "exhibit_title")) {
        database.exec(
          "ALTER TABLE memory_images ADD COLUMN exhibit_title TEXT NOT NULL DEFAULT ''",
        );
      }
      if (!hasColumn(database, "memory_images", "exhibit_description")) {
        database.exec(
          "ALTER TABLE memory_images ADD COLUMN exhibit_description TEXT NOT NULL DEFAULT ''",
        );
      }
      database.exec(`
        CREATE UNIQUE INDEX IF NOT EXISTS memory_images_unique_photo
        ON memory_images(memory_id, storage_key)
      `);
    },
  },
  {
    version: 2,
    migrate(database) {
      if (!hasColumn(database, "uploaded_photos", "library_archived_at")) {
        database.exec("ALTER TABLE uploaded_photos ADD COLUMN library_archived_at TEXT");
      }
      database.exec(`
        UPDATE uploaded_photos
        SET used_at = (
          SELECT MIN(memory_images.created_at)
          FROM memory_images
          WHERE memory_images.storage_key = uploaded_photos.optimized_storage_key
        )
        WHERE used_at IS NULL
          AND EXISTS (
            SELECT 1
            FROM memory_images
            WHERE memory_images.storage_key = uploaded_photos.optimized_storage_key
          );
        CREATE INDEX IF NOT EXISTS uploaded_photos_library
        ON uploaded_photos(used_at, library_archived_at, created_at DESC);
      `);
    },
  },
  {
    version: 3,
    migrate(database) {
      if (!hasColumn(database, "photo_deletion_jobs", "original_storage_key")) {
        database.exec("ALTER TABLE photo_deletion_jobs ADD COLUMN original_storage_key TEXT");
      }
      database.exec(`
        CREATE TABLE IF NOT EXISTS pending_uploads (
          id TEXT PRIMARY KEY,
          storage_key TEXT NOT NULL UNIQUE,
          created_at TEXT NOT NULL,
          last_error TEXT
        )
      `);
    },
  },
  {
    version: 4,
    migrate(database) {
      database.exec(`
        DELETE FROM memory_relations
        WHERE rowid NOT IN (
          SELECT MIN(rowid)
          FROM memory_relations
          GROUP BY min(memory_id, related_memory_id), max(memory_id, related_memory_id)
        );
        CREATE UNIQUE INDEX IF NOT EXISTS memory_relations_undirected
        ON memory_relations(min(memory_id, related_memory_id), max(memory_id, related_memory_id));
      `);
    },
  },
  {
    version: 5,
    migrate(database) {
      if (!hasColumn(database, "stages", "is_public")) {
        database.exec(
          "ALTER TABLE stages ADD COLUMN is_public INTEGER NOT NULL DEFAULT 1 CHECK (is_public IN (0, 1))",
        );
      }
      if (!hasColumn(database, "memories", "is_public")) {
        database.exec(
          "ALTER TABLE memories ADD COLUMN is_public INTEGER NOT NULL DEFAULT 1 CHECK (is_public IN (0, 1))",
        );
      }
      database.exec(
        "CREATE INDEX IF NOT EXISTS memory_images_storage_key ON memory_images(storage_key)",
      );
    },
  },
  {
    version: 6,
    migrate(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          email TEXT NOT NULL COLLATE NOCASE UNIQUE,
          password_hash TEXT NOT NULL,
          display_name TEXT NOT NULL,
          email_verified INTEGER NOT NULL DEFAULT 0 CHECK (email_verified IN (0, 1)),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )
      `);
    },
  },
  {
    version: 7,
    migrate(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS email_verification_tokens (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          token_hash TEXT NOT NULL UNIQUE,
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL
        )
      `);
    },
  },
  {
    version: 8,
    migrate(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS user_sessions (
          token_hash TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS user_sessions_user_id ON user_sessions(user_id);
      `);
    },
  },
  {
    version: 9,
    migrate(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS password_reset_tokens (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          token_hash TEXT NOT NULL UNIQUE,
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL
        )
      `);
    },
  },
  {
    version: 10,
    migrate(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS museums (
          id TEXT PRIMARY KEY,
          owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          name TEXT NOT NULL CHECK (length(trim(name)) > 0),
          slug TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (length(trim(slug)) > 0),
          description TEXT NOT NULL DEFAULT '',
          cover_photo_id TEXT REFERENCES uploaded_photos(id) ON DELETE SET NULL,
          version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'active',
          storage_quota_bytes INTEGER NOT NULL DEFAULT 0 CHECK (storage_quota_bytes >= 0),
          storage_used_bytes INTEGER NOT NULL DEFAULT 0 CHECK (storage_used_bytes >= 0)
        )
      `);
    },
  },
  {
    version: 11,
    migrate(database) {
      const duplicate = database
        .prepare("SELECT owner_id FROM museums GROUP BY owner_id HAVING COUNT(*) > 1 LIMIT 1")
        .get();
      if (duplicate)
        throw new Error("Cannot enforce unique Museum ownership: duplicate Museum owners exist");
      database.exec("CREATE UNIQUE INDEX IF NOT EXISTS museums_owner_unique ON museums(owner_id)");
    },
  },
  {
    version: 12,
    migrate(database) {
      for (const table of ["memories", "stages", "uploaded_photos"]) {
        if (!hasColumn(database, table, "museum_id")) {
          database.exec(
            `ALTER TABLE ${table} ADD COLUMN museum_id TEXT REFERENCES museums(id) ON DELETE RESTRICT`,
          );
        }
      }
    },
  },
  {
    version: 13,
    migrate(database) {
      for (const table of [
        "stage_covers",
        "memory_images",
        "memory_relations",
        "later_notes",
        "share_configs",
        "photo_deletion_jobs",
        "pending_uploads",
      ]) {
        if (!hasColumn(database, table, "museum_id")) {
          database.exec(
            `ALTER TABLE ${table} ADD COLUMN museum_id TEXT REFERENCES museums(id) ON DELETE RESTRICT`,
          );
        }
      }
    },
  },
  {
    version: 14,
    migrate(database) {
      database.exec(museumMembershipSchemaSql);
    },
  },
  {
    version: 15,
    migrate(database) {
      database.exec(inviteLinkSchemaSql);
    },
  },
  {
    version: 16,
    migrate(database) {
      for (const column of ["created_by_user_id", "last_edited_by_user_id"]) {
        if (!hasColumn(database, "memories", column)) {
          database.exec(
            `ALTER TABLE memories ADD COLUMN ${column} TEXT REFERENCES users(id) ON DELETE SET NULL`,
          );
        }
      }
    },
  },
  {
    version: 17,
    migrate(database) {
      for (const [table, columns] of [
        ["stages", ["created_by_user_id", "last_edited_by_user_id"]],
        ["museums", ["last_edited_by_user_id"]],
      ] as const) {
        for (const column of columns) {
          if (!hasColumn(database, table, column)) {
            database.exec(
              `ALTER TABLE ${table} ADD COLUMN ${column} TEXT REFERENCES users(id) ON DELETE SET NULL`,
            );
          }
        }
      }
    },
  },
  {
    version: 18,
    migrate(database) {
      if (!hasColumn(database, "memories", "version")) {
        database.exec(
          "ALTER TABLE memories ADD COLUMN version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1)",
        );
      }
    },
  },
  {
    version: 19,
    migrate(database) {
      if (!hasColumn(database, "stages", "version"))
        database.exec(
          "ALTER TABLE stages ADD COLUMN version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1)",
        );
    },
  },
  {
    version: 20,
    migrate(database) {
      database.exec(auditLogSchemaSql);
    },
  },
  {
    version: 21,
    migrate(database) {
      if (!hasColumn(database, "museums", "storage_usage_ready")) {
        database.exec(
          "ALTER TABLE museums ADD COLUMN storage_usage_ready INTEGER NOT NULL DEFAULT 0 CHECK (storage_usage_ready IN (0,1))",
        );
      }
      database.exec(photoStorageUsageSchemaSql);
    },
  },
  {
    version: 22,
    migrate(database) {
      // Transfers may add another Museum to an Owner; each Museum still has one owner_id.
      database.exec("DROP INDEX IF EXISTS museums_owner_unique");
      if (hasColumn(database, "museums", "owner_id")) {
        database.exec("CREATE INDEX IF NOT EXISTS museums_owner_index ON museums(owner_id)");
      }
    },
  },
  {
    version: 23,
    migrate(database) {
      if (!hasColumn(database, "museums", "deletion_scheduled_at")) {
        database.exec("ALTER TABLE museums ADD COLUMN deletion_scheduled_at TEXT");
      }
    },
  },
  {
    version: 24,
    migrate(database) {
      database.exec(museumNotificationSchemaSql);
    },
  },
  {
    version: 25,
    migrate(database) {
      database.exec(supportAccessSchemaSql);
    },
  },
  {
    version: 26,
    migrate(database) {
      database.exec(museumPermanentDeletionSchemaSql);
    },
  },
  {
    version: 27,
    migrate(database) {
      database.exec(emailCodeSchemaSql);
    },
  },
  {
    version: 28,
    migrate(database) {
      if (!hasColumn(database, "museums", "owner_id")) return;
      if (
        database
          .prepare("SELECT owner_id FROM museums GROUP BY owner_id HAVING COUNT(*)>1 LIMIT 1")
          .get()
      ) {
        throw new Error(
          "Task13B: multiple owned palaces require an explicit migration decision; no records were merged or deleted",
        );
      }
      database.exec("CREATE UNIQUE INDEX IF NOT EXISTS museums_owner_unique ON museums(owner_id)");
    },
  },
  {
    version: 29,
    migrate(database) {
      // Databases without the ownership model have no collaboration grants to migrate.
      if (!hasColumn(database, "museums", "owner_id")) return;
      if (!hasColumn(database, "museums", "museum_type")) {
        if (
          database
            .prepare("SELECT owner_id FROM museums GROUP BY owner_id HAVING COUNT(*)>1 LIMIT 1")
            .get()
        ) {
          throw new Error(
            "Collaboration migration requires explicit palace type mapping; no data changed",
          );
        }
        database.exec(
          "ALTER TABLE museums ADD COLUMN museum_type TEXT NOT NULL DEFAULT 'private' CHECK (museum_type IN ('private','shared'))",
        );
      }
      // Preserve the index name used by maintenance fixtures; constrain only private palaces.
      database.exec("DROP INDEX IF EXISTS museums_owner_unique");
      database.exec(
        "CREATE UNIQUE INDEX museums_owner_unique ON museums(owner_id) WHERE museum_type='private'",
      );
      // Retain historical relationship records without restoring their authorization.
      database.exec("UPDATE museum_memberships SET status='revoked' WHERE status='active'");
      database
        .prepare("UPDATE invite_links SET revoked_at=? WHERE revoked_at IS NULL")
        .run(new Date().toISOString());
    },
  },
  {
    version: 30,
    migrate(database) {
      if (!hasColumn(database, "museums", "owner_id")) return;
      if (!hasColumn(database, "users", "storage_quota_bytes")) {
        database.exec(
          "ALTER TABLE users ADD COLUMN storage_quota_bytes INTEGER CHECK (storage_quota_bytes >= 0)",
        );
      }
      if (
        database
          .prepare(
            `SELECT m.owner_id FROM museums m JOIN users u ON u.id=m.owner_id
        WHERE u.storage_quota_bytes IS NULL GROUP BY m.owner_id HAVING COUNT(*)>1 LIMIT 1`,
          )
          .get()
      ) {
        throw new Error(
          "Account quota migration requires explicit multi-palace quota mapping; no quotas were combined",
        );
      }
      // NULL means no allowance has been assigned. Only a single legacy palace is unambiguous.
      database.exec(`UPDATE users SET storage_quota_bytes=(SELECT storage_quota_bytes FROM museums WHERE owner_id=users.id)
        WHERE storage_quota_bytes IS NULL AND (SELECT COUNT(*) FROM museums WHERE owner_id=users.id)=1`);
    },
  },
  {
    version: 31,
    migrate(database) {
      database.exec(emailInviteSchemaSql);
    },
  },
  {
    version: 32,
    migrate(database) {
      if (!hasColumn(database, "later_notes", "id")) return;
      // Historical authors are unknown: do not infer them from the palace owner or last editor.
      for (const [column, definition] of [
        ["author_user_id", "TEXT REFERENCES users(id) ON DELETE SET NULL"],
        ["trashed_at", "TEXT"],
        ["updated_at", "TEXT"],
        ["version", "INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1)"],
      ]) {
        if (!hasColumn(database, "later_notes", column))
          database.exec(`ALTER TABLE later_notes ADD COLUMN ${column} ${definition}`);
      }
    },
  },
  {
    version: 33,
    migrate(database) {
      if (
        hasColumn(database, "uploaded_photos", "id") &&
        !hasColumn(database, "uploaded_photos", "trashed_at")
      )
        database.exec("ALTER TABLE uploaded_photos ADD COLUMN trashed_at TEXT");
    },
  },
  {
    version: 34,
    migrate(database) {
      if (!hasColumn(database, "audit_logs", "id")) return;
      if (!hasColumn(database, "audit_logs", "actor_name"))
        database.exec("ALTER TABLE audit_logs ADD COLUMN actor_name TEXT");
      // Only explicit historical permanent-delete events justify clearing an object's detail.
      // Old nicknames stay NULL: today's profile cannot prove the nickname at operation time.
      database.exec(`UPDATE audit_logs SET diff=NULL WHERE EXISTS (
        SELECT 1 FROM audit_logs deleted WHERE deleted.museum_id=audit_logs.museum_id
        AND deleted.object_type=audit_logs.object_type AND deleted.object_id=audit_logs.object_id
        AND deleted.action IN ('memory.permanent','stage.permanent','laterNote.permanent','photo.permanent','photo.deleteQueued'))`);
    },
  },
  {
    version: 35,
    migrate(database) {
      database.exec(ownerTransferRequestSchemaSql);
    },
  },
  {
    version: 36,
    migrate(database) {
      for (const [column, definition] of [
        ["deletion_attempts", "INTEGER NOT NULL DEFAULT 0 CHECK(deletion_attempts>=0)"],
        ["deletion_last_error", "TEXT"],
        ["deletion_next_attempt_at", "TEXT"],
      ])
        if (hasColumn(database, "museums", "id") && !hasColumn(database, "museums", column))
          database.exec(`ALTER TABLE museums ADD COLUMN ${column} ${definition}`);
    },
  },
  {
    version: 37,
    migrate: ensureMuseumVisitToken,
  },
  {
    version: 38,
    migrate(database) {
      // Local pre-release databases may have recorded the photo index as version 37.
      ensureMuseumVisitToken(database);
      const columns = ["museum_id", "created_at", "id", "trashed_at"];
      if (!columns.every((column) => hasColumn(database, "uploaded_photos", column))) return;
      database.exec(`
        CREATE INDEX IF NOT EXISTS photo_catalog_page
        ON uploaded_photos(museum_id, created_at DESC, id DESC)
        WHERE trashed_at IS NULL
      `);
    },
  },
  {
    version: 39,
    migrate(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS memory_drafts (
          id TEXT PRIMARY KEY,
          museum_id TEXT NOT NULL REFERENCES museums(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          content TEXT NOT NULL,
          version INTEGER NOT NULL DEFAULT 1,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS memory_drafts_by_author
          ON memory_drafts(museum_id, user_id, updated_at DESC);
      `);
    },
  },
  {
    version: 40,
    migrate(database) {
      if (!hasColumn(database, "memories", "id")) return;
      if (!hasColumn(database, "memories", "event_date"))
        database.exec("ALTER TABLE memories ADD COLUMN event_date TEXT");
      if (hasColumn(database, "memories", "museum_id") && hasColumn(database, "memories", "trashed_at"))
        database.exec(`CREATE INDEX IF NOT EXISTS memory_anniversaries
          ON memories(museum_id, substr(event_date, 6), event_date DESC)
          WHERE trashed_at IS NULL AND event_date IS NOT NULL`);
    },
  },
];

export function runDatabaseMigrations(database: DatabaseSync): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL
    )
  `);
  const applied = new Set(
    (
      database.prepare("SELECT version FROM schema_migrations").all() as Array<{ version: number }>
    ).map((row) => row.version),
  );
  const record = database.prepare(
    "INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)",
  );

  for (const migration of migrations) {
    if (applied.has(migration.version)) continue;
    withTransaction(database, () => {
      migration.migrate(database);
      record.run(migration.version, new Date().toISOString());
    });
  }
}
