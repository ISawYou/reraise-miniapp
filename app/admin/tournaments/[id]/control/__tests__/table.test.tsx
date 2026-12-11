import {act} from "react";
import {createRoot,type Root} from "react-dom/client";
import {beforeEach,afterEach,it,expect,vi} from "vitest";
import {TournamentConsole,type Row} from "../table";
import {resetPkoLedgerControllersForTests} from "../pko-ledger-controller";
import {replayPkoEvents,type PkoEvent} from "@/lib/progressive-knockout-core";
import {getPkoActionEligibility} from "../pko-player-quick-actions";
import type {PkoLedger} from "../pko-ledger-controller";
const h=vi.hoisted(()=>({request:vi.fn()}));
vi.mock("@/lib/client-request",()=>({fetchAdminJson:h.request}));
let root:Root,el:HTMLDivElement;
const row=(id:string,status="registered"):Row=>({id,name:id,status,arrived:false,eliminated:false,time:null,rebuys:1,addons:0});
beforeEach(()=>{resetPkoLedgerControllersForTests();Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});el=document.createElement("div");document.body.append(el);root=createRoot(el);h.request.mockReset();});
afterEach(async()=>{await act(async()=>root.unmount());el.remove();});
const mount=async(locked=false,rows=[row("A"),row("B")])=>act(async()=>root.render(<TournamentConsole id="t1" title="Classic" locked={locked} rows={rows}/>));
it.each([
 ["bounty", "current", ["+5 очков за нокаут", "+2 очка за участие", "Очки за итоговое место"]],
 ["bounty", "bounty_rebalance_v1", ["+10 очков за нокаут", "+2 очка за участие", "Очки за итоговое место"]],
 ["progressive_knockout", "current", ["6 очков — стартовый баунти"]],
 ["progressive_knockout", "bounty_rebalance_v1", ["10 очков — стартовый баунти"]],
] as const)("shows compact versioned staff scoring copy for %s/%s",async(type,version,expected)=>{
 await act(async()=>root.render(<TournamentConsole id="t" title="T" type={type} scoringRulesVersion={version} locked={false} rows={[row("A")]}/>));
 const context=el.querySelector("[data-context]")!.textContent!;
 for(const line of expected)expect(context).toContain(line);
 expect(context).not.toMatch(/max\(|ceil\(|\b[PEM]\b|bounty_rebalance_v1/);
});
it("explains both qualifying Boss Bounty bonus cases in the compact control copy",async()=>{
 await act(async()=>root.render(<TournamentConsole id="t" title="T" type="boss_bounty" locked={false} rows={[row("A")]}/>));
 expect(el.querySelector("[data-context]")!.textContent).toContain("+10 дополнительных очков за выбивание Босса или за нокаут, совершённый Боссом");
});
const input=(name:string)=>el.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)!;
async function edit(name:string,value:string){await act(async()=>{const i=input(name);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(i,value);i.dispatchEvent(new Event("input",{bubbles:true}));});}
async function blur(name:string){await act(async()=>input(name).dispatchEvent(new FocusEvent("focusout",{bubbles:true})));}
it("keeps inputs mounted/focused and lets another row save while a request is pending",async()=>{
 let resolve!:(v:object)=>void;h.request.mockImplementationOnce(()=>new Promise(r=>{resolve=r;})).mockResolvedValue({});await mount();
 const original=input("A: rebuys");await edit("A: rebuys","2");await blur("A: rebuys");
 await act(async()=>input("B: arrived").click());expect(h.request).toHaveBeenCalledTimes(2);expect(input("B: arrived").disabled).toBe(false);
 await act(async()=>input("A: addons").focus());await act(async()=>resolve({}));expect(input("A: rebuys")).toBe(original);expect(document.activeElement).toBe(input("A: addons"));
});
it("shares the PKO ledger with desktop/mobile rows and exposes live entry and KO shortcuts",async()=>{
 const events:PkoEvent[]=[{kind:"entry",eventId:"ea",entryId:"a1",playerId:"A"},{kind:"entry",eventId:"eb",entryId:"b1",playerId:"B"}];
 const ledger={revision:2,events,snapshot:replayPkoEvents(events)};h.request.mockImplementation((url:string)=>Promise.resolve(url.endsWith("/operations")?{rows:[]}:ledger));
 await act(async()=>root.render(<TournamentConsole id="pko" title="PKO" type="progressive_knockout" locked={false} rows={[{...row("A"),arrived:true},{...row("B"),arrived:true},{...row("C"),arrived:true}]}/>));
 expect(el.querySelector('[data-player-id="A"] [data-pko-player-summary]')?.textContent).toContain("Входы 1 · баунти 6 · очки KO 0");
 expect(el.querySelector('[data-mobile-player="A"] [data-pko-mobile-summary]')?.textContent).toContain("Входы 1 · баунти 6 · очки KO 0");
 const quick=el.querySelector<HTMLButtonElement>('[data-player-id="A"] [data-pko-ko]')!;
 await act(async()=>quick.click());
 expect(el.querySelector<HTMLSelectElement>('select[aria-label="Выбывший вход PKO"]')?.value).toBe("a1");
 expect(el.querySelector<HTMLSelectElement>('[aria-label="Получатель KO"] option[value="b1"]')).not.toBeNull();
 expect(el.querySelector('[data-pko-ledger]')?.getAttribute("data-expanded")).toBe("true");
 const firstEntry=el.querySelector<HTMLButtonElement>('[data-player-id="C"] [data-pko-entry]')!;
 expect(firstEntry.textContent).toBe("Первый вход");
 await act(async()=>firstEntry.click());
 expect(JSON.parse(h.request.mock.calls[1][1].body).event).toMatchObject({kind:"entry",playerId:"C"});
});
it("blocks a duplicate active entry instead of exposing an unsafe row shortcut",()=>{
 const ledger={revision:2,events:[],snapshot:{...replayPkoEvents([]),entries:[
  {entryId:"active-1",playerId:"A",bounty:6,earnedKoPoints:0,winnerBountyPoints:0,status:"active" as const},
  {entryId:"active-2",playerId:"A",bounty:6,earnedKoPoints:0,winnerBountyPoints:0,status:"active" as const},
 ]}} as PkoLedger;
 const availability=getPkoActionEligibility({id:"A",name:"A",status:"registered",arrived:true},false,ledger);
 expect(availability.canAct).toBe(false);expect(availability.reason).toContain("больше одного активного входа");
});
it("serializes shared entries/addon payloads, retains later edits and deduplicates blur",async()=>{
 let resolve!:(v:object)=>void;h.request.mockImplementationOnce(()=>new Promise(r=>{resolve=r;})).mockResolvedValue({});await mount();
 await edit("A: rebuys","2");await blur("A: rebuys");await blur("A: rebuys");await edit("A: addons","3");await blur("A: addons");expect(h.request).toHaveBeenCalledTimes(1);
 await edit("A: rebuys","4");await act(async()=>resolve({}));expect(input("A: rebuys").value).toBe("4");expect(h.request).toHaveBeenCalledTimes(2);expect(JSON.parse(h.request.mock.calls[1][1].body)).toMatchObject({rebuys:2,addons:3});expect(h.request.mock.calls[0][2]).toEqual({retries:0});
});
it("marks failed cells unsaved with exact error and permits explicit retry",async()=>{
 h.request.mockRejectedValueOnce(new Error("Конфликт записи: 409")).mockResolvedValue({});await mount();await edit("A: rebuys","7");await blur("A: rebuys");
 expect(el.textContent).toContain("Не сохранено: Конфликт записи: 409");expect(input("A: rebuys").value).toBe("7");expect(el.querySelector('[data-testid="totals"]')!.textContent).toContain("Входы: 2");expect(h.request).toHaveBeenCalledTimes(1);
 await act(async()=>Array.from(el.querySelectorAll("button")).find(b=>b.textContent==="Повторить")!.click());expect(el.querySelector('[data-testid="totals"]')!.textContent).toContain("Входы: 8");
});
it.each([true,false])("locks all operational cells for readonly or ineligible registrations (%s)",async locked=>{
 await mount(locked,locked?[row("A")]:[row("A","waitlist"),row("B","cancelled")]);for(const i of el.querySelectorAll<HTMLInputElement>('tbody input'))expect(i.disabled).toBe(true);expect(h.request).not.toHaveBeenCalled();
});
it("excludes waitlisted and cancelled players from all totals",async()=>{await mount(false,[row("A"),{...row("B","attended"),arrived:true,rebuys:2,addons:1}, {...row("C","waitlist"),arrived:true,rebuys:10},{...row("D","cancelled"),rebuys:20}]);expect(Array.from(el.querySelectorAll("[data-kpi]")).map(e=>e.textContent)).toEqual(["Игроки: 2","Пришли: 1","В игре: 1","Выбыли: 0","Первые входы: 2","Входы: 3","повторный вход: 1","Дополнительный вход: 1","Бесплатные повторные входы: 0 + ?"]);});
it("Enter moves to the next input and commits the previous numeric cell",async()=>{h.request.mockResolvedValue({});await mount();await edit("A: rebuys","3");await act(async()=>{input("A: rebuys").focus();input("A: rebuys").dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}));});expect(document.activeElement).toBe(input("A: addons"));expect(h.request).toHaveBeenCalledTimes(1);});
it("open PG qualification final permits comment and live flags but keeps entries and completion restricted",async()=>{h.request.mockResolvedValue({row:{playerId:"A",version:1,comment:"Final note"}});await act(async()=>root.render(<TournamentConsole id="final" title="Final" locked={false} type="qualification_final" status="open" source="POSTGRESQL" rows={[row("A")]}/>));const textarea=el.querySelector<HTMLTextAreaElement>('textarea')!;expect(textarea.disabled).toBe(false);expect(input("A: arrived").disabled).toBe(false);expect(input("A: eliminated").disabled).toBe(false);expect(input("A: rebuys").disabled).toBe(true);expect(el.textContent).not.toContain("Проверить завершение");await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value")!.set!.call(textarea,"Final note");textarea.dispatchEvent(new Event("input",{bubbles:true}));});await act(async()=>textarea.dispatchEvent(new FocusEvent("focusout",{bubbles:true})));expect(JSON.parse(h.request.mock.calls[0][1].body)).toMatchObject({patch:{comment:"Final note"}});});
it("Phoenix renders no editable free reentry or Дополнительный вход column",async()=>{await act(async()=>root.render(<TournamentConsole id="phoenix" title="Phoenix" locked={false} type="phoenix" rows={[row("A")]}/>));expect(el.querySelector('thead')!.textContent).not.toContain("Бесплатные повторные входы");expect(el.querySelector('thead')!.textContent).not.toContain("Дополнительный вход");});
it.each([['classic',false,false,false],['bounty',true,false,false],['boss_bounty',true,true,false],['mystery_bounty',false,false,true]] as const)('preserves canonical %s columns',async(type,ko,boss,mystery)=>{await act(async()=>root.render(<TournamentConsole id="t" title="T" type={type} locked={false} rows={[row('A')]}/>));const labels=Array.from(el.querySelectorAll('thead th')).map(e=>e.textContent);expect(labels.some(s=>s?.endsWith('KO'))).toBe(ko);expect(labels.some(s=>s?.endsWith('Boss KO'))).toBe(boss);expect(labels.some(s=>s?.endsWith('Конверты'))).toBe(mystery);expect(el.textContent).not.toContain('Способ оплаты');});
it('filters and sorts without unmounting player drafts or issuing writes',async()=>{await mount(false,[row('A'),{...row('B'),arrived:true}]);const original=input('A: rebuys');await edit('A: rebuys','7');await edit('Поиск игрока','B');expect(original.closest('tr')!.hidden).toBe(true);await edit('Поиск игрока','');expect(input('A: rebuys')).toBe(original);expect(original.value).toBe('7');await act(async()=>el.querySelector<HTMLButtonElement>('button[aria-label="Сортировать по никнейму"]')!.click());expect(el.querySelector('tbody tr td')!.textContent).toContain('B');const select=el.querySelector('select')!;await act(async()=>{select.value='active';select.dispatchEvent(new Event('change',{bubbles:true}));});expect(el.textContent).toContain('Показано 1 из 2');expect(h.request).not.toHaveBeenCalled();});
it('updates scoring totals from persisted server response, not an unsaved draft',async()=>{h.request.mockResolvedValue({row:{playerId:'A',version:1,knockouts:3}});await act(async()=>root.render(<TournamentConsole id="t" title="Bounty" type="bounty" locked={false} rows={[row('A')]}/>));expect(el.querySelector('[data-testid="totals"]')!.textContent).toContain('KO: 0 + ?');await edit('A: KO','3');expect(el.querySelector('[data-testid="totals"]')!.textContent).toContain('KO: 0 + ?');await blur('A: KO');expect(el.querySelector('[data-testid="totals"]')!.textContent).toContain('KO: 3');});
it('retains focused dirty inputs during periodic live refresh',async()=>{vi.useFakeTimers();try{h.request.mockResolvedValue({rows:[],liveRows:[{...row('A'),rebuys:2},row('B')]});await mount();const original=input('A: rebuys');await edit('A: rebuys','9');await act(async()=>original.focus());await act(async()=>vi.advanceTimersByTimeAsync(15000));expect(input('A: rebuys')).toBe(original);expect(original.value).toBe('9');expect(document.activeElement).toBe(original);expect(h.request).toHaveBeenCalledTimes(1);expect(h.request.mock.calls[0][0]).toContain('/operations');}finally{vi.useRealTimers();}});
it('saves final attendance and elimination through the existing serialized APIs and refreshes canonical places',async()=>{
 let resolve!:(value:object)=>void;h.request.mockImplementationOnce(()=>new Promise(r=>{resolve=r;})).mockResolvedValueOnce({eliminated_at:'2026-11-14T10:00:00Z'}).mockResolvedValueOnce({rows:[],liveRows:[{...row('A'),arrived:true,eliminated:true,derivedPlace:1}]});
 await act(async()=>root.render(<TournamentConsole id="final" title="Final" type="qualification_final" status="open" source="POSTGRESQL" locked={false} rows={[row('A')]}/>));
 await act(async()=>input('A: arrived').click());await act(async()=>input('A: eliminated').click());expect(h.request).toHaveBeenCalledTimes(1);await act(async()=>resolve({arrived:true}));expect(h.request.mock.calls.map(c=>c[0])).toEqual(['/api/admin/tournaments/final/attendance','/api/admin/tournaments/final/eliminate','/api/admin/tournaments/final/operations']);expect(JSON.parse(h.request.mock.calls[0][1].body)).toEqual({player_id:'A',arrived:true});expect(JSON.parse(h.request.mock.calls[1][1].body)).toEqual({player_id:'A',eliminated:true});expect(input('A: rebuys').disabled).toBe(true);expect(el.querySelector('input[aria-label="A: addons"]')).toBeNull();expect(el.querySelector('input[aria-label="A: KO"]')).toBeNull();expect(el.textContent).not.toContain('Проверить завершение');expect(el.textContent).toContain('Состав и завершение финала отбора');
});
it.each([
 ['completed','POSTGRESQL','registered',true],['open','LEGACY_GOOGLE_SHEETS','registered',true],['open','POSTGRESQL','cancelled',false],['open','POSTGRESQL','waitlist',false],['closed','POSTGRESQL','registered',false],['draft','POSTGRESQL','registered',false],
])('keeps final flags locked for %s/%s/%s',async(status,source,registration,locked)=>{await act(async()=>root.render(<TournamentConsole id="f" title="Final" type="qualification_final" status={status} source={source} locked={locked} rows={[row('A',registration)]}/>));expect(input('A: arrived').disabled).toBe(true);expect(input('A: eliminated').disabled).toBe(true);expect(input('A: rebuys').disabled).toBe(true);expect(h.request).not.toHaveBeenCalled();});
