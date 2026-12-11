import { createRoot } from "react-dom/client";
import { replayPkoEvents, type PkoEvent } from "@/lib/progressive-knockout-core";
import { PkoLedgerPanel } from "@/app/admin/tournaments/[id]/control/pko-ledger-panel";
import { PkoPlayerQuickActions } from "@/app/admin/tournaments/[id]/control/pko-player-quick-actions";
import "./style.css";

type Player = { id: string; name: string; status: string; arrived: boolean; eliminated: boolean; rebuys: number };
type Ledger = { revision: number; events: PkoEvent[]; snapshot: ReturnType<typeof replayPkoEvents> };
type QaState = {
  posts: string[];
  uncertainNext: boolean;
  conflictNext: boolean;
  finishLostResponse: boolean;
  delayNextGet: boolean;
  failNextGet: boolean;
  delayedGetPending: boolean;
  resolveDelayedGet?: () => void;
  setUncertain(): void;
  setConflict(): void;
  setFinishLostResponse(): void;
  setDelayGet(): void;
  setFailGet(): void;
  resolveGet(): void;
};

const qa: QaState = {
  posts: [], uncertainNext: false, conflictNext: false, finishLostResponse: false,
  delayNextGet: false, failNextGet: false, delayedGetPending: false,
  setUncertain() { this.uncertainNext = true; },
  setConflict() { this.conflictNext = true; },
  setFinishLostResponse() { this.finishLostResponse = true; },
  setDelayGet() { this.delayNextGet = true; },
  setFailGet() { this.failNextGet = true; },
  resolveGet() { this.resolveDelayedGet?.(); },
};
const rebalancedRules = new URLSearchParams(location.search).get("rules") === "rebalance";

let events: PkoEvent[] = [];
const initialEntries = Number(new URLSearchParams(location.search).get("entries")) || 45;
const startingBounty = rebalancedRules ? 10 : 6;
events = Array.from({ length: initialEntries }, (_, i) => ({ kind: "entry", eventId: `seed-event-${i + 1}`, entryId: `entry-${i + 1}`, playerId: `p${i + 1}`, startingBounty }));
if (new URLSearchParams(location.search).get("delayinitial") === "1") qa.delayNextGet = true;
declare global { interface Window { __pkoQA: QaState } }
window.__pkoQA = qa;

function makeLedger(stream: PkoEvent[]): Ledger {
  return { revision: stream.length, events: stream, snapshot: replayPkoEvents(stream) };
}
function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/json" } });
}

const nativeFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!url.includes("/api/admin/tournaments/pko-browser-qa/pko-ledger")) return nativeFetch(input, init);
  if (!init?.method || init.method === "GET") {
    const captured = makeLedger([...events]);
    if (qa.failNextGet) { qa.failNextGet = false; throw new TypeError("simulated GET network failure"); }
    if (qa.delayNextGet) {
      qa.delayNextGet = false;
      qa.delayedGetPending = true;
      return new Promise(resolve => {
        qa.resolveDelayedGet = () => { qa.delayedGetPending = false; resolve(jsonResponse(captured)); };
      });
    }
    return jsonResponse(captured);
  }
  const body = typeof init.body === "string" ? init.body : "{}";
  qa.posts.push(body);
  const request = JSON.parse(body) as { expectedRevision: number; event: PkoEvent };
  if (qa.conflictNext) { qa.conflictNext = false; return jsonResponse({ error: "Revision conflict" }, 409); }
  if (request.expectedRevision !== events.length) return jsonResponse({ error: "Revision conflict" }, 409);
  if (qa.uncertainNext) { qa.uncertainNext = false; throw new TypeError("simulated POST network failure"); }
  try {
    const persistedEvent = request.event.kind === "entry"
      ? { ...request.event, startingBounty }
      : request.event;
    events = [...events, persistedEvent];
    const result = jsonResponse(makeLedger(events));
    replayPkoEvents(events);
    if (persistedEvent.kind === "finish" && qa.finishLostResponse) {
      qa.finishLostResponse = false;
      return jsonResponse({ error: "simulated gateway timeout after commit" }, 503);
    }
    return result;
  } catch (error) {
    events = events.slice(0, -1);
    return jsonResponse({ error: error instanceof Error ? error.message : "invalid event" }, 422);
  }
};

const players: Player[] = Array.from({ length: 50 }, (_, index) => ({
  id: `p${index + 1}`,
  name: index === 48 ? `Игрок-${"ОченьДлинныйНикнейм".repeat(4)}-49` : index === 49 ? `Игрок-${"ДлинноеИмя".repeat(5)}-50` : `Игрок ${String(index + 1).padStart(2, "0")}`,
  status: "registered", arrived: true, eliminated: false, rebuys: 1,
}));
const locked = new URLSearchParams(location.search).get("locked") === "1";

function App() {
  return <main className="app-shell">
    <header><p>TEST HARNESS · synthetic only</p><h1>Progressive Knockout — staff console</h1><p>50 synthetic players · initial ledger: 45 entries</p></header>
    <div className="layout">
      <section className="player-list desktop" aria-label="Desktop player actions">
        <h2>Игроки — таблица</h2>{players.map(player => <article key={player.id} className="player-row" data-row={player.id} data-player-id={player.id}><strong title={player.name}>{player.name}</strong><PkoPlayerQuickActions tournamentId="pko-browser-qa" player={player} locked={locked} compact scoringRulesVersion={rebalancedRules ? "bounty_rebalance_v1" : "current"}/></article>)}
      </section>
    <PkoLedgerPanel id="pko-browser-qa" players={players} locked={locked} scoringRulesVersion={rebalancedRules ? "bounty_rebalance_v1" : "current"} onChanged={() => {}} />
      <section className="player-list mobile" aria-label="Mobile player actions">
        <h2>Игроки — карточки</h2>{players.map(player => <article key={player.id} className="player-row" data-row={player.id} data-mobile-player={player.id}><strong title={player.name}>{player.name}</strong><PkoPlayerQuickActions tournamentId="pko-browser-qa" player={player} locked={locked} scoringRulesVersion={rebalancedRules ? "bounty_rebalance_v1" : "current"}/></article>)}
      </section>
    </div>
  </main>;
}

createRoot(document.getElementById("root")!).render(<App />);
