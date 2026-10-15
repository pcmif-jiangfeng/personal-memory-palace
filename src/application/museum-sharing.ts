import { randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { requireMuseumOwnerInDatabase } from "../data/museum-access.ts";
import { writeAuditLogInDatabase } from "../data/audit-log.ts";
import { readNullableString } from "../data/row-readers.ts";
import { withTransaction } from "../data/transaction.ts";
import { ApiError } from "../http/errors.ts";

export function configureMuseumVisitInDatabase(
  db: DatabaseSync,
  userId: string | null,
  museumId: string,
  enabled: boolean,
) {
  return withTransaction(db, () => {
    const access = requireMuseumOwnerInDatabase(db, userId, museumId);
    if (access.status !== "active") throw new ApiError("MUSEUM_NOT_FOUND", 404);
    const before = readNullableString(
      db.prepare("SELECT visit_token FROM museums WHERE id=?").get(museumId)!,
      "visit_token",
    );
    if (Boolean(before) === enabled) return before;
    const token = enabled ? randomBytes(32).toString("base64url") : null;
    // Share state is independent of profile drafts; profile writes never overwrite this column.
    db.prepare("UPDATE museums SET visit_token=? WHERE id=?").run(token, museumId);
    writeAuditLogInDatabase(db, {
      actorUserId: access.userId,
      museumId,
      objectType: "museum",
      objectId: museumId,
      action: enabled ? "museum.shareEnabled" : "museum.shareDisabled",
      diff: { visitorSharing: { before: Boolean(before), after: enabled } },
    });
    return token;
  });
}
