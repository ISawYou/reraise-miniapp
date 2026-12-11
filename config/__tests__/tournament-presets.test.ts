import { describe, expect, it } from "vitest";
import {
  FINAL_MONTH_PRESET,
  presetToTournamentFields,
  tournamentToPreset,
  TOURNAMENT_PRESET_TEMPLATES,
} from "@/config/tournament-presets";

describe("presetToTournamentFields", () => {
  it("maps final_month -> tournament_type=classic, is_final=true", () => {
    expect(presetToTournamentFields(FINAL_MONTH_PRESET)).toEqual({
      tournament_type: "classic",
      is_final: true,
    });
  });

  it("maps a normal type straight through with is_final=false", () => {
    expect(presetToTournamentFields("phoenix")).toEqual({
      tournament_type: "phoenix",
      is_final: false,
    });
  });

  it("classic (the normal option) and final_month never collide on the same fields", () => {
    expect(presetToTournamentFields("classic")).toEqual({
      tournament_type: "classic",
      is_final: false,
    });
    expect(presetToTournamentFields(FINAL_MONTH_PRESET)).toEqual({
      tournament_type: "classic",
      is_final: true,
    });
  });
});

describe("tournamentToPreset -- inverse mapping for loading the edit form", () => {
  it("an is_final tournament always maps back to final_month, regardless of its persisted tournament_type", () => {
    expect(tournamentToPreset({ tournament_type: "classic", is_final: true })).toBe(
      FINAL_MONTH_PRESET,
    );
  });

  it("a normal tournament maps back to its own tournament_type", () => {
    expect(tournamentToPreset({ tournament_type: "bounty", is_final: false })).toBe("bounty");
  });
});

describe("version-neutral scoring preset descriptions", () => {
  it("keeps numeric KO scoring out of stored templates", () => {
    for (const type of ["bounty", "boss_bounty", "progressive_knockout"] as const) {
      expect(TOURNAMENT_PRESET_TEMPLATES[type].description).not.toMatch(/(?:нокаут|баунти)[^.!?]{0,80}(?:\+\s*\d|\b(?:5|6|10)\s*очк)/i);
      expect(TOURNAMENT_PRESET_TEMPLATES[type].description).not.toMatch(/20%|естественн\w* пул|рейтингов\w* формул/i);
    }
  });

  it("keeps PKO re-entry, earned points and winner remainder rules in the template", () => {
    const description = TOURNAMENT_PRESET_TEMPLATES.progressive_knockout.description;
    expect(description).toContain("новый баунти");
    expect(description).toContain("заработанные очки сохраняются");
    expect(description).toContain("победителю начисляется оставшийся баунти");
  });

  it("defers Boss KO eligibility to the tournament's published rules", () => {
    const description = TOURNAMENT_PRESET_TEMPLATES.boss_bounty.description;
    expect(description).toContain("выбивание Босса");
    expect(description).toContain("нокаут, совершённый Боссом");
    expect(description).toContain("какие события учитываются в конкретном турнире");
    expect(description).not.toMatch(/\+?\d+\s*очк/);
  });
});

describe("crazy_pineapple preset", () => {
  it("has a shared template with the exact product copy", () => {
    expect(TOURNAMENT_PRESET_TEMPLATES.crazy_pineapple).toEqual({
      title: "CRAZY PINEAPPLE",
      description:
        "Динамичный формат Hold’em с дополнительной картой на старте. Каждый игрок получает 3 закрытые карты вместо двух. Префлоп и флоп играются по правилам обычного Texas Hold’em, а после завершения торговли на флопе каждый оставшийся игрок обязан сбросить одну из трёх карманных карт. Терн и ривер проходят уже с двумя картами на руках, а итоговая комбинация составляется из лучших 5 доступных карт. Больше стартовых комбинаций, больше решений и больше экшена. Повторные и дополнительные входы увеличивают рейтинговый пул. Стартовый стек — 30 000 фишек. Дополнительный вход — 60 000 фишек.",
    });
  });

  it("presetToTournamentFields maps it straight through as a normal, non-final type", () => {
    expect(presetToTournamentFields("crazy_pineapple")).toEqual({
      tournament_type: "crazy_pineapple",
      is_final: false,
    });
  });

  it("tournamentToPreset maps a non-final crazy_pineapple tournament back to itself", () => {
    expect(
      tournamentToPreset({ tournament_type: "crazy_pineapple", is_final: false }),
    ).toBe("crazy_pineapple");
  });

  it("does not disturb the final_month preset mapping", () => {
    expect(presetToTournamentFields(FINAL_MONTH_PRESET)).toEqual({
      tournament_type: "classic",
      is_final: true,
    });
  });
});
