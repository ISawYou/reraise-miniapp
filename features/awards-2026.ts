import "server-only";
import { getAwards2026Type } from "@/lib/awards-2026/catalog";
import { playerAwardRepository } from "@/lib/repositories";
import type { AwardPreparationInput, ExactPlayerCandidate, PlayerAwardGrantInput, PlayerAwardRow } from "@/lib/repositories/player-award";

export type Awards2026AdminItem = {
  recipientKey: string;
  recipientName: string;
  awardKey: string;
  title: string;
  nomination: string;
  description: string;
  imageUrl: string;
  location: string | null;
  status: "prepared" | "granted" | "unresolved";
  resolution: "exact" | "not_found" | "ambiguous";
  candidates: ExactPlayerCandidate[];
  matchedPlayerId: string | null;
  manualMatch: boolean;
  grantedAt: string | null;
  grantedByName: string | null;
};

export type Awards2026ImportItem = {
  awardYear: 2026;
  recipientKey: string;
  recipientName: string;
  awardKey: string;
  title: string;
  nomination: string;
  description: string;
  location: string | null;
};

export class Awards2026Error extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "Awards2026Error";
  }
}

function boundedText(value: unknown, field: string, maxLength: number): string {
  if (typeof value !== "string") throw new Awards2026Error(`Поле «${field}» должно быть текстом`, 400);
  const text = value.trim();
  if (!text || text.length > maxLength) throw new Awards2026Error(`Поле «${field}» пустое или превышает ${maxLength} символов`, 400);
  return text;
}

export function validateAwards2026Import(input: unknown): Awards2026ImportItem[] {
  if (!Array.isArray(input) || input.length === 0 || input.length > 100) {
    throw new Awards2026Error("Импорт должен содержать от 1 до 100 наград", 400);
  }
  const keys = new Set<string>();
  const items = input.map((raw, index) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Awards2026Error(`Запись ${index + 1} должна быть объектом`, 400);
    const item = raw as Record<string, unknown>;
    const recipientKey = boundedText(item.recipientKey, "recipientKey", 160);
    if (!/^awards_2026:(champion|laureate|ambassador|team):[a-z0-9-]+$/.test(recipientKey)) {
      throw new Awards2026Error(`Некорректный ключ награды в записи ${index + 1}`, 400);
    }
    if (keys.has(recipientKey)) throw new Awards2026Error("В импорте есть повторяющийся ключ награды", 409);
    keys.add(recipientKey);
    if (item.awardYear !== 2026) throw new Awards2026Error(`Год награды в записи ${index + 1} должен быть 2026`, 400);
    const awardKey = boundedText(item.awardKey, "awardKey", 100);
    const award = getAwards2026Type(awardKey);
    if (!award) throw new Awards2026Error(`Неизвестный тип награды в записи ${index + 1}`, 400);
    const location = item.location == null ? null : boundedText(item.location, "location", 120);
    return {
      awardYear: 2026 as const,
      recipientKey,
      recipientName: boundedText(item.recipientName, "recipientName", 160),
      awardKey,
      title: award.title,
      nomination: boundedText(item.nomination, "nomination", 160),
      description: boundedText(item.description, "description", 1000),
      location,
    };
  });
  return items;
}

async function resolveImport(items: Awards2026ImportItem[]) {
  const matches = await playerAwardRepository.resolveExactNames(items.map((item) => item.recipientName));
  return items.map((item) => ({ item, candidates: matches.get(item.recipientName) ?? [] }));
}

export async function previewAwards2026Import(input: unknown) {
  const resolved = await resolveImport(validateAwards2026Import(input));
  return resolved.map(({ item, candidates }) => ({
    ...item,
    imageUrl: getAwards2026Type(item.awardKey)!.imageUrl,
    resolution: candidates.length === 1 ? "exact" as const : candidates.length === 0 ? "not_found" as const : "ambiguous" as const,
    candidates,
  }));
}

export async function importAwards2026Recipients(input: unknown, manualMappings: unknown, actorId: string) {
  const items = validateAwards2026Import(input);
  if (manualMappings != null && (typeof manualMappings !== "object" || Array.isArray(manualMappings))) {
    throw new Awards2026Error("Некорректный выбор аккаунтов", 400);
  }
  const mappings = (manualMappings ?? {}) as Record<string, unknown>;
  const allowedKeys = new Set(items.map((item) => item.recipientKey));
  if (Object.keys(mappings).some((key) => !allowedKeys.has(key))) throw new Awards2026Error("Выбор аккаунта содержит неизвестный ключ", 400);
  const resolved = await resolveImport(items);
  const rows: AwardPreparationInput[] = resolved.map(({ item, candidates }) => {
    const manualId = mappings[item.recipientKey];
    if (manualId !== undefined && typeof manualId !== "string") throw new Awards2026Error("Выбранный аккаунт имеет неверный идентификатор", 400);
    if (typeof manualId === "string" && !candidates.some((candidate) => candidate.id === manualId)) {
      throw new Awards2026Error("Можно выбрать только один из точно совпавших аккаунтов", 409);
    }
    const uniqueId = candidates.length === 1 ? candidates[0].id : null;
    return {
      ...item,
      matchedPlayerId: typeof manualId === "string" ? manualId : uniqueId,
      manualMatch: typeof manualId === "string",
    };
  });
  const saved = await playerAwardRepository.savePreparations(rows, actorId);
  const inserted = new Set(saved.insertedKeys);
  return {
    importedCount: saved.insertedKeys.length,
    alreadyPreparedCount: rows.length - inserted.size,
    unresolvedCount: saved.rows.filter((row) => row.matchedPlayerId === null).length,
  };
}

export async function getAwards2026AdminPreview(): Promise<Awards2026AdminItem[]> {
  const preparations = await playerAwardRepository.listPreparations();
  if (preparations.length === 0) return [];
  const [grants, exactMatches, assignedCandidates] = await Promise.all([
    playerAwardRepository.listByRecipientKeys(preparations.map((item) => item.recipientKey)),
    playerAwardRepository.resolveExactNames(preparations.map((item) => item.recipientName)),
    playerAwardRepository.findCanonicalPlayersByIds(preparations.flatMap((item) => item.matchedPlayerId ? [item.matchedPlayerId] : [])),
  ]);
  const grantsByKey = new Map(grants.map((grant) => [grant.recipientKey, grant]));
  const assignedById = new Map(assignedCandidates.map((candidate) => [candidate.sourceId, candidate]));

  return preparations.map((item) => {
    const grant = grantsByKey.get(item.recipientKey);
    const assigned = item.matchedPlayerId ? assignedById.get(item.matchedPlayerId) : undefined;
    const candidates = assigned
      ? [{ id: assigned.id, displayName: assigned.displayName }]
      : exactMatches.get(item.recipientName) ?? [];
    const resolution = assigned || candidates.length === 1 ? "exact" : candidates.length === 0 ? "not_found" : "ambiguous";
    const assignedId = assigned?.id ?? (candidates.length === 1 ? candidates[0].id : null);
    const award = getAwards2026Type(item.awardKey);
    if (!award) throw new Awards2026Error("Подготовлена неизвестная награда. Обратитесь к администратору", 500);
    return {
      recipientKey: item.recipientKey,
      recipientName: item.recipientName,
      awardKey: item.awardKey,
      title: item.title,
      nomination: item.nomination,
      description: item.description,
      imageUrl: award.imageUrl,
      location: item.location,
      status: grant ? "granted" : assignedId ? "prepared" : "unresolved",
      resolution,
      candidates,
      matchedPlayerId: assignedId,
      manualMatch: item.manualMatch,
      grantedAt: grant?.grantedAt.toISOString() ?? null,
      grantedByName: grant?.grantedByName ?? null,
    };
  });
}

export async function setManualAwards2026Match(input: { recipientKey: string; playerId: string; actorId: string; searchTerm?: string }) {
  const preview = await getAwards2026AdminPreview();
  const target = preview.find((item) => item.recipientKey === input.recipientKey);
  if (!target) throw new Awards2026Error("Подготовленная награда не найдена", 404);
  if (target.status === "granted") throw new Awards2026Error("Уже вручённую награду нельзя переназначить", 409);
  const searchCandidates = target.candidates.length === 0 && input.searchTerm
    ? await playerAwardRepository.searchCanonicalPlayers(input.searchTerm)
    : target.candidates;
  if (!searchCandidates.some((candidate) => candidate.id === input.playerId)) {
    throw new Awards2026Error("Выберите один из показанных точных аккаунтов", 409);
  }
  const row = await playerAwardRepository.setManualPreparationMatch(input.recipientKey, input.playerId, input.actorId);
  if (!row) throw new Awards2026Error("Подготовленная награда не найдена", 404);
  return row;
}

export async function searchAwards2026Players(query: unknown): Promise<ExactPlayerCandidate[]> {
  if (typeof query !== "string" || query.trim().length < 2 || query.trim().length > 80) {
    throw new Awards2026Error("Для поиска укажите от 2 до 80 символов", 400);
  }
  return playerAwardRepository.searchCanonicalPlayers(query.trim());
}

const grantInput = (item: Awards2026AdminItem, playerId: string): PlayerAwardGrantInput => ({
  playerId,
  awardKey: item.awardKey,
  recipientKey: item.recipientKey,
  title: item.title,
  nomination: item.nomination,
  description: item.description,
  location: item.location,
});

export async function grantPreparedAwards2026(input: {
  actorId: string;
  recipientKey?: string;
  allResolved?: boolean;
}): Promise<{ granted: PlayerAwardRow[]; unresolved: number; alreadyGranted: number }> {
  if ((input.recipientKey ? 1 : 0) + (input.allResolved ? 1 : 0) !== 1) {
    throw new Awards2026Error("Выберите одну награду или подтверждение всех сопоставленных наград", 400);
  }
  const preview = await getAwards2026AdminPreview();
  let selected: Awards2026AdminItem[];
  if (input.recipientKey) {
    const target = preview.find((item) => item.recipientKey === input.recipientKey);
    if (!target) throw new Awards2026Error("Подготовленная награда не найдена", 404);
    if (target.status === "unresolved" || !target.matchedPlayerId) {
      throw new Awards2026Error(target.resolution === "ambiguous"
        ? "Для получателя найдено несколько аккаунтов. Выберите аккаунт перед вручением."
        : "Точный аккаунт не найден. Награду можно оставить до позднего сопоставления.", 409);
    }
    if (target.status === "granted") return { granted: [], unresolved: 0, alreadyGranted: 1 };
    selected = [target];
  } else {
    selected = preview.filter((item) => item.status === "prepared" && item.matchedPlayerId);
    if (selected.length === 0) throw new Awards2026Error("Нет однозначно сопоставленных наград для вручения", 409);
  }
  const rows = selected.map((item) => grantInput(item, item.matchedPlayerId!));
  const result = await playerAwardRepository.grantMany(rows, input.actorId);
  const grantedKeys = new Set(result.insertedRecipientKeys);
  return {
    granted: result.rows.filter((item) => grantedKeys.has(item.recipientKey)),
    unresolved: input.allResolved ? preview.filter((item) => item.status === "unresolved").length : 0,
    alreadyGranted: rows.length - grantedKeys.size,
  };
}

export async function getPlayerAwards2026(playerId: string): Promise<Array<{
  id: string;
  awardKey: string;
  title: string;
  nomination: string;
  description: string;
  imageUrl: string;
  location: string | null;
  grantedAt: string;
  acknowledgedAt: string | null;
}>> {
  const rows = await playerAwardRepository.findForCanonicalPlayer(playerId);
  return rows.map((row) => ({
    id: row.id,
    awardKey: row.awardKey,
    title: row.title,
    nomination: row.nomination,
    description: row.description,
    imageUrl: getAwards2026Type(row.awardKey)?.imageUrl ?? "/awards/2026/laureate.webp",
    location: row.location,
    grantedAt: row.grantedAt.toISOString(),
    acknowledgedAt: row.acknowledgedAt?.toISOString() ?? null,
  }));
}

export async function acknowledgePlayerAwards2026(playerId: string): Promise<number> {
  return playerAwardRepository.acknowledgeForCanonicalPlayer(playerId);
}
