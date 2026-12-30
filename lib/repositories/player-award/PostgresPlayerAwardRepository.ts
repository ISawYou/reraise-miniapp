import "server-only";
import { alias } from "drizzle-orm/pg-core";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { playerAchievements, playerAwardPreparations, playerAwards, players } from "@/lib/db/schema";
import type {
  AwardPreparationInput,
  AwardPreparationRow,
  ExactPlayerCandidate,
  PlayerAwardGrantInput,
  PlayerAwardRepository,
  PlayerAwardRow,
} from "./PlayerAwardRepository";

type ExactMatchRow = { requestedName: string; id: string; displayName: string };

export class PostgresPlayerAwardRepository implements PlayerAwardRepository {
  async resolveExactNames(names: string[]): Promise<Map<string, ExactPlayerCandidate[]>> {
    const uniqueNames = [...new Set(names.map((name) => name.trim()).filter(Boolean))];
    const result = new Map(uniqueNames.map((name) => [name, [] as ExactPlayerCandidate[]]));
    if (uniqueNames.length === 0) return result;

    const requested = sql.join(uniqueNames.map((name) => sql`SELECT ${name}::text AS name`), sql` UNION ALL `);
    const rows = await db.execute(sql`
      WITH RECURSIVE requested(name) AS (${requested}),
      walk(original_id, resolved_id, merged_into_player_id, depth) AS (
        SELECT p.id, p.id, p.merged_into_player_id, 0 FROM public.players p
        UNION ALL
        SELECT w.original_id, p.id, p.merged_into_player_id, w.depth + 1
        FROM walk w JOIN public.players p ON p.id = w.merged_into_player_id
        WHERE w.merged_into_player_id IS NOT NULL AND w.depth < 64
      ),
      canonical AS (
        SELECT DISTINCT ON (original_id) original_id, resolved_id AS player_id
        FROM walk WHERE merged_into_player_id IS NULL ORDER BY original_id, depth DESC
      ),
      matches AS (
        SELECT DISTINCT requested.name AS "requestedName", canonical.player_id AS id,
          root.display_name AS "displayName"
        FROM requested
        JOIN public.players matched ON
          lower(btrim(matched.display_name)) = lower(btrim(requested.name))
          OR lower(btrim(coalesce(matched.admin_display_name, ''))) = lower(btrim(requested.name))
          OR lower(btrim(coalesce(matched.username, ''))) = lower(btrim(requested.name))
        JOIN canonical ON canonical.original_id = matched.id
        JOIN public.players root ON root.id = canonical.player_id
        WHERE root.merged_into_player_id IS NULL
      )
      SELECT "requestedName", id::text, "displayName" FROM matches
      ORDER BY "requestedName", "displayName", id
    `) as unknown as ExactMatchRow[];

    for (const row of rows) result.get(row.requestedName)?.push({ id: row.id, displayName: row.displayName });
    return result;
  }

  async searchCanonicalPlayers(query: string): Promise<ExactPlayerCandidate[]> {
    const term = query.trim().toLowerCase();
    if (term.length < 2) return [];
    return await db.execute(sql`
      WITH RECURSIVE walk(original_id, resolved_id, merged_into_player_id, depth) AS (
        SELECT p.id, p.id, p.merged_into_player_id, 0 FROM public.players p
        UNION ALL
        SELECT w.original_id, p.id, p.merged_into_player_id, w.depth + 1
        FROM walk w JOIN public.players p ON p.id = w.merged_into_player_id
        WHERE w.merged_into_player_id IS NOT NULL AND w.depth < 64
      ),
      canonical AS (
        SELECT DISTINCT ON (original_id) original_id, resolved_id AS player_id
        FROM walk WHERE merged_into_player_id IS NULL ORDER BY original_id, depth DESC
      ),
      matches AS (
        SELECT DISTINCT canonical.player_id AS id, root.display_name AS "displayName"
        FROM public.players matched
        JOIN canonical ON canonical.original_id = matched.id
        JOIN public.players root ON root.id = canonical.player_id
        WHERE root.merged_into_player_id IS NULL AND (
          position(${term} in lower(btrim(root.display_name))) > 0 OR
          position(${term} in lower(btrim(coalesce(matched.admin_display_name, '')))) > 0 OR
          position(${term} in lower(btrim(coalesce(matched.username, '')))) > 0
        )
      )
      SELECT id::text, "displayName" FROM matches ORDER BY "displayName", id LIMIT 12
    `) as unknown as ExactPlayerCandidate[];
  }

  async findCanonicalPlayersByIds(playerIds: string[]): Promise<Array<ExactPlayerCandidate & { sourceId: string }>> {
    const ids = [...new Set(playerIds)].filter(Boolean);
    if (ids.length === 0) return [];
    const input = sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `);
    return await db.execute(sql`
      WITH RECURSIVE walk(original_id, resolved_id, merged_into_player_id, depth) AS (
        SELECT p.id, p.id, p.merged_into_player_id, 0 FROM public.players p WHERE p.id IN (${input})
        UNION ALL
        SELECT w.original_id, p.id, p.merged_into_player_id, w.depth + 1
        FROM walk w JOIN public.players p ON p.id = w.merged_into_player_id
        WHERE w.merged_into_player_id IS NOT NULL AND w.depth < 64
      ),
      canonical AS (
        SELECT DISTINCT ON (original_id) original_id, resolved_id AS player_id
        FROM walk WHERE merged_into_player_id IS NULL ORDER BY original_id, depth DESC
      )
      SELECT canonical.original_id::text AS "sourceId", root.id::text AS id, root.display_name AS "displayName"
      FROM canonical JOIN public.players root ON root.id = canonical.player_id
      ORDER BY root.display_name, root.id
    `) as unknown as Array<ExactPlayerCandidate & { sourceId: string }>;
  }

  async listPreparations(): Promise<AwardPreparationRow[]> {
    const rows = await db.select().from(playerAwardPreparations).orderBy(asc(playerAwardPreparations.preparedAt), asc(playerAwardPreparations.recipientKey));
    return rows.map((row) => ({
      ...row,
      awardYear: 2026,
      preparedAt: row.preparedAt instanceof Date ? row.preparedAt : new Date(row.preparedAt),
    }));
  }

  async savePreparations(rows: AwardPreparationInput[], actorId: string): Promise<{ rows: AwardPreparationRow[]; insertedKeys: string[] }> {
    if (rows.length === 0) return { rows: [], insertedKeys: [] };
    return db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('reraise:awards-2026:prepare', 0))`);
      const current: AwardPreparationRow[] = [];
      const insertedKeys: string[] = [];
      for (const input of rows) {
        const [existing] = await tx.select().from(playerAwardPreparations)
          .where(eq(playerAwardPreparations.recipientKey, input.recipientKey)).limit(1);
        if (!existing) {
          const [inserted] = await tx.insert(playerAwardPreparations).values({
            awardYear: input.awardYear,
            recipientKey: input.recipientKey,
            recipientName: input.recipientName,
            awardKey: input.awardKey,
            title: input.title,
            nomination: input.nomination,
            description: input.description,
            location: input.location,
            matchedPlayerId: input.matchedPlayerId,
            manualMatch: input.manualMatch,
            matchedAt: input.matchedPlayerId ? new Date() : null,
            preparedByPlayerId: actorId,
            matchedByPlayerId: input.manualMatch ? actorId : null,
          }).returning();
          if (inserted) {
            current.push({ ...inserted, awardYear: 2026, preparedAt: inserted.preparedAt instanceof Date ? inserted.preparedAt : new Date(inserted.preparedAt) });
            insertedKeys.push(input.recipientKey);
          }
          continue;
        }

        const sameContent = existing.awardYear === input.awardYear && existing.recipientName === input.recipientName &&
          existing.awardKey === input.awardKey && existing.title === input.title && existing.nomination === input.nomination &&
          existing.description === input.description && existing.location === input.location;
        if (!sameContent) throw new Error("Уже подготовленная награда с этим ключом содержит другие данные. Импорт остановлен без замены.");

        let next = existing;
        if (!existing.manualMatch && input.matchedPlayerId && existing.matchedPlayerId !== input.matchedPlayerId) {
          const [updated] = await tx.update(playerAwardPreparations).set({
            matchedPlayerId: input.matchedPlayerId,
            matchedAt: new Date(),
            matchedByPlayerId: input.manualMatch ? actorId : null,
            manualMatch: input.manualMatch,
          }).where(eq(playerAwardPreparations.id, existing.id)).returning();
          if (updated) next = updated;
        }
        current.push({ ...next, awardYear: 2026, preparedAt: next.preparedAt instanceof Date ? next.preparedAt : new Date(next.preparedAt) });
      }
      return { rows: current, insertedKeys };
    });
  }

  async setManualPreparationMatch(recipientKey: string, playerId: string, actorId: string): Promise<AwardPreparationRow | null> {
    const [row] = await db.update(playerAwardPreparations).set({
      matchedPlayerId: playerId,
      manualMatch: true,
      matchedAt: new Date(),
      matchedByPlayerId: actorId,
    }).where(eq(playerAwardPreparations.recipientKey, recipientKey)).returning();
    return row ? { ...row, awardYear: 2026, preparedAt: row.preparedAt instanceof Date ? row.preparedAt : new Date(row.preparedAt) } : null;
  }

  async listByRecipientKeys(keys: string[]): Promise<PlayerAwardRow[]> {
    if (keys.length === 0) return [];
    const actor = alias(players, "award_grant_actor");
    return await db.select({
      id: playerAwards.id,
      playerId: playerAwards.playerId,
      awardKey: playerAwards.awardKey,
      recipientKey: playerAwards.recipientKey,
      title: playerAwards.title,
      nomination: playerAwards.nomination,
      description: playerAwards.description,
      location: playerAwards.location,
      grantedAt: playerAwards.grantedAt,
      grantedByPlayerId: playerAwards.grantedByPlayerId,
      grantedByName: actor.displayName,
      acknowledgedAt: playerAwards.acknowledgedAt,
    }).from(playerAwards).innerJoin(actor, eq(actor.id, playerAwards.grantedByPlayerId))
      .where(inArray(playerAwards.recipientKey, keys)).orderBy(asc(playerAwards.grantedAt));
  }

  async findForCanonicalPlayer(playerId: string): Promise<PlayerAwardRow[]> {
    const result = await db.execute(sql`
      WITH RECURSIVE walk(original_id, resolved_id, merged_into_player_id, depth) AS (
        SELECT p.id, p.id, p.merged_into_player_id, 0 FROM public.players p
        UNION ALL
        SELECT w.original_id, p.id, p.merged_into_player_id, w.depth + 1
        FROM walk w JOIN public.players p ON p.id = w.merged_into_player_id
        WHERE w.merged_into_player_id IS NOT NULL AND w.depth < 64
      ),
      canonical AS (
        SELECT DISTINCT ON (original_id) original_id, resolved_id AS player_id
        FROM walk WHERE merged_into_player_id IS NULL ORDER BY original_id, depth DESC
      ),
      owned AS (
        SELECT DISTINCT ON (award.award_key) award.id, award.player_id, award.award_key,
          award.recipient_key, award.title, award.nomination, award.description, award.location,
          award.granted_at, award.granted_by_player_id, award.acknowledged_at
        FROM public.player_awards award
        JOIN canonical ON canonical.original_id = award.player_id
        WHERE canonical.player_id = ${playerId}::uuid
        ORDER BY award.award_key, award.granted_at, award.id
      )
      SELECT owned.id::text AS id, owned.player_id::text AS "playerId", owned.award_key AS "awardKey",
        owned.recipient_key AS "recipientKey", owned.title, owned.nomination, owned.description,
        owned.location, owned.granted_at AS "grantedAt", owned.granted_by_player_id::text AS "grantedByPlayerId",
        actor.display_name AS "grantedByName", owned.acknowledged_at AS "acknowledgedAt"
      FROM owned JOIN public.players actor ON actor.id = owned.granted_by_player_id
      ORDER BY owned.granted_at, owned.id
    `) as unknown as PlayerAwardRow[];
    return result.map((row) => ({
      ...row,
      grantedAt: row.grantedAt instanceof Date ? row.grantedAt : new Date(row.grantedAt),
      acknowledgedAt: row.acknowledgedAt == null ? null : row.acknowledgedAt instanceof Date ? row.acknowledgedAt : new Date(row.acknowledgedAt),
    }));
  }

  async grantMany(rows: PlayerAwardGrantInput[], actorId: string): Promise<{ rows: PlayerAwardRow[]; insertedRecipientKeys: string[] }> {
    if (rows.length === 0) return { rows: [], insertedRecipientKeys: [] };
    return db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('reraise:awards-2026:grant', 0))`);
      const insert = await tx.insert(playerAwards).values(rows.map((row) => ({
        playerId: row.playerId,
        awardKey: row.awardKey,
        recipientKey: row.recipientKey,
        title: row.title,
        nomination: row.nomination,
        description: row.description,
        location: row.location,
        grantedAt: new Date(),
        grantedByPlayerId: actorId,
      }))).onConflictDoNothing().returning({
        playerId: playerAwards.playerId,
        awardKey: playerAwards.awardKey,
        recipientKey: playerAwards.recipientKey,
        completedAt: playerAwards.grantedAt,
      });
      if (insert.length > 0) {
        await tx.insert(playerAchievements).values(insert.map((row) => ({
          playerId: row.playerId,
          achievementCode: row.awardKey,
          currentValue: 1,
          completedAt: row.completedAt,
          updatedAt: row.completedAt,
        }))).onConflictDoUpdate({
          target: [playerAchievements.playerId, playerAchievements.achievementCode],
          set: {
            currentValue: sql`greatest(${playerAchievements.currentValue}, 1)`,
            completedAt: sql`coalesce(${playerAchievements.completedAt}, excluded.completed_at)`,
            updatedAt: sql`excluded.updated_at`,
          },
        });
      }
      const keys = rows.map((row) => row.recipientKey);
      const actor = alias(players, "award_grant_actor");
      const current = await tx.select({
        id: playerAwards.id,
        playerId: playerAwards.playerId,
        awardKey: playerAwards.awardKey,
        recipientKey: playerAwards.recipientKey,
        title: playerAwards.title,
        nomination: playerAwards.nomination,
        description: playerAwards.description,
        location: playerAwards.location,
        grantedAt: playerAwards.grantedAt,
        grantedByPlayerId: playerAwards.grantedByPlayerId,
        grantedByName: actor.displayName,
        acknowledgedAt: playerAwards.acknowledgedAt,
      }).from(playerAwards).innerJoin(actor, eq(actor.id, playerAwards.grantedByPlayerId))
        .where(inArray(playerAwards.recipientKey, keys)).orderBy(asc(playerAwards.grantedAt));
      return { rows: current, insertedRecipientKeys: insert.map((row) => row.recipientKey) };
    });
  }

  async acknowledgeForCanonicalPlayer(playerId: string): Promise<number> {
    const result = await db.execute(sql`
      WITH RECURSIVE walk(original_id, resolved_id, merged_into_player_id, depth) AS (
        SELECT p.id, p.id, p.merged_into_player_id, 0 FROM public.players p
        UNION ALL
        SELECT w.original_id, p.id, p.merged_into_player_id, w.depth + 1
        FROM walk w JOIN public.players p ON p.id = w.merged_into_player_id
        WHERE w.merged_into_player_id IS NOT NULL AND w.depth < 64
      ),
      canonical AS (
        SELECT DISTINCT ON (original_id) original_id, resolved_id AS player_id
        FROM walk WHERE merged_into_player_id IS NULL ORDER BY original_id, depth DESC
      )
      UPDATE public.player_awards award SET acknowledged_at = statement_timestamp()
      WHERE award.acknowledged_at IS NULL
        AND award.player_id IN (SELECT original_id FROM canonical WHERE player_id = ${playerId}::uuid)
      RETURNING award.id
    `) as unknown as Array<{ id: string }>;
    return result.length;
  }
}
