import "server-only";
import {getTournamentSource} from "@/lib/tournament-source";
import {getAdminTournamentParticipants,getTournamentById,getTournamentAttendance,getTournamentEliminations,getTournamentRebuyState,getDerivedEliminationPlaces,saveTournamentResults} from "@/features/tournaments";
import {getTournamentLateRegistrationSnapshot} from "@/features/late-registration";
import {getMysteryBountySnapshot} from "@/features/mystery-bounty";
import {tournamentOperationsRepository,OperationsError} from "@/lib/repositories/tournament-operations/PostgresTournamentOperationsRepository";
import {operationFieldsFor,validateMysteryAllocation,assertPhoenixFreeReentries,resolveOperationalNumbers,usesNumericDefaults} from "@/lib/tournament-operation-fields";
import {calculateRatingPointsForTournament} from "@/features/rating-v2";
import {getTournamentMaxTotalEntries,isRatingEligibleTournament} from "@/lib/tournament-helpers";
import {postgresCompletionFingerprint} from "./postgres-completion-fingerprint";
import {finishPokerClockTournament} from "@/lib/poker-clock-client";
import {pkoLedgerRepository} from "@/lib/repositories/pko/PostgresPkoLedgerRepository";
import {validatePkoCompletion,addPkoRatingPoints} from "@/lib/pko-completion";

export type CompletionBlocker={player_id:string;display_name:string;fields:string[]};
export class CompletionReadinessError extends OperationsError{
 constructor(public blockers:CompletionBlocker[]){super(`Невозможно завершить: заполните и проверьте данные всех участников:\n${blockers.map(b=>`${b.display_name}: ${b.fields.join(", ")}`).join("\n")}`,409);}
}

export async function previewPostgresCompletion(id:string){
 const fingerprint=await postgresCompletionFingerprint(id);
 const [t,participants,attendance,entries,eliminations,operations,frozen,mystery]=await Promise.all([getTournamentById(id),getAdminTournamentParticipants(id),getTournamentAttendance(id),getTournamentRebuyState(id),getTournamentEliminations(id),tournamentOperationsRepository.read(id),getTournamentLateRegistrationSnapshot(id),getMysteryBountySnapshot(id)]);
 if(t.status==="completed")throw new OperationsError("Турнир уже завершён",409);
 if(t.tournament_type==="qualification_final")throw new OperationsError("Завершите финал на трёх оставшихся игроках в редакторе отбора",409);
 if(t.tournament_type==="progressive_knockout"&&!isRatingEligibleTournament(t))throw new OperationsError("PKO не может быть финалом месяца вне рейтинга",409);
 const source=await getTournamentSource(id);
 if(source!=="POSTGRESQL")throw new OperationsError("Для нового завершения нужен PostgreSQL-источник",409);
 const defaults=usesNumericDefaults(t.status,source);
 const roster=participants.filter(p=>["registered","attended"].includes(p.status));
 if(!roster.length)throw new OperationsError("Нет участников",409);
 const fields=operationFieldsFor(t.tournament_type);
 const derivedPlaces=await getDerivedEliminationPlaces(id);
 const blockers:CompletionBlocker[]=[];
 const effectivePlaces=new Map<string,number>();
 for(const p of roster){
  const op=resolveOperationalNumbers(t.tournament_type,operations.find(o=>o.playerId===p.player_id),defaults),a=attendance.get(p.player_id),b=entries.get(p.player_id),e=eliminations.get(p.player_id);
  const place=e?.eliminated?derivedPlaces.get(p.player_id)??op?.place:op?.place;
  const missing:string[]=[];
  if(!a)missing.push("Приход");
  if(!b)missing.push("Входы / дополнительный вход");
  if(place==null)missing.push("Место / порядок выбытия");else effectivePlaces.set(p.player_id,place);
  if(a?.arrived){
   if(b&&b.rebuys<1)missing.push("Минимум один вход для пришедшего игрока");
  }
  try{assertPhoenixFreeReentries(t.tournament_type,op?.freeReentries);}catch(error){missing.push((error as Error).message);}
  const maxEntries=getTournamentMaxTotalEntries(t);
  if(b&&((maxEntries!=null&&b.rebuys>maxEntries)||(t.tournament_type==="phoenix"&&b.addons!==0)))missing.push(t.tournament_type==="phoenix"?`PHOENIX: максимум ${maxEntries??2} входа и без дополнительных входов`:`Максимум ${maxEntries} входа`);
  if(missing.length)blockers.push({player_id:p.player_id,display_name:p.admin_nick,fields:missing});
 }
 // Keep canonical derived places and the existing 1..N rule; report all
 // conflicting places alongside missing fields without inventing a finish.
 for(const p of roster){const place=effectivePlaces.get(p.player_id);if(place!=null&&(!Number.isInteger(place)||place<1||place>roster.length||[...effectivePlaces.values()].filter(v=>v===place).length>1)){
  const existing=blockers.find(b=>b.player_id===p.player_id);const message="Места должны быть уникальными и последовательными от 1 до числа участников";
  if(existing)existing.fields.push(message);else blockers.push({player_id:p.player_id,display_name:p.admin_nick,fields:[message]});
 }}
 if(blockers.length)throw new CompletionReadinessError(blockers);
 const rows=roster.map(p=>{
  const op=resolveOperationalNumbers(t.tournament_type,operations.find(o=>o.playerId===p.player_id),defaults),a=attendance.get(p.player_id),b=entries.get(p.player_id);
  assertPhoenixFreeReentries(t.tournament_type,op?.freeReentries);
  const eliminated=eliminations.get(p.player_id)?.eliminated??false;
  const place=eliminated?derivedPlaces.get(p.player_id)??op?.place:op?.place;
  if(place==null||!a||!b)throw new OperationsError(`${p.admin_nick}: заполните место, приход и входы`,409);
  if(a.arrived&&b.rebuys<1)throw new OperationsError(`${p.admin_nick}: пришедшему игроку нужен минимум один вход`,409);
  const maxEntries=getTournamentMaxTotalEntries(t);
  if((maxEntries!=null&&b.rebuys>maxEntries)||(t.tournament_type==="phoenix"&&b.addons!==0))throw new OperationsError(t.tournament_type==="phoenix"?`PHOENIX: максимум ${maxEntries??2} входа и без дополнительных входов`:`Максимум ${maxEntries} входа`,409);
  return {player_id:p.player_id,display_name:p.admin_nick,place,arrived:a.arrived,entries:b.rebuys,addons:b.addons,knockouts:fields.includes("knockouts")?op.knockouts??0:0,boss_knockouts:fields.includes("bossKnockouts")?op.bossKnockouts??0:0,mystery_bounty_points:fields.includes("mysteryPoints")?op.mysteryPoints??0:0,free_reentries:op.freeReentries??0,eliminated};
 });
 const places=rows.map(r=>r.place).sort((a,b)=>a-b);if(places.some((p,i)=>p!==i+1))throw new OperationsError("Места должны быть уникальными и последовательными от 1 до числа участников",409);
 if(t.tournament_type==="mystery_bounty")validateMysteryAllocation(roster.map(p=>resolveOperationalNumbers(t.tournament_type,operations.find(o=>o.playerId===p.player_id),defaults)),mystery);
 // PKO uses the event ledger, never a manually-entered numeric KO counter.
 // All physical entry counts and the winner must reconcile BEFORE rating is frozen.
 const allocation=t.tournament_type==="progressive_knockout"
  ? validatePkoCompletion(rows, (await pkoLedgerRepository.read(id)).events)
  : null;
 const effectiveRows=allocation?rows.map(row=>({...row,knockouts:allocation.perPlayer.get(row.player_id)?.soloKnockouts??0})):rows;
 const scoringRulesVersion=t.scoring_rules_version??"current";
 if(frozen?.scoring_rules_version&&frozen.scoring_rules_version!==scoringRulesVersion)throw new OperationsError("Версия рейтинговых правил не совпадает с зафиксированной сеткой мест",409);
 const rating=calculateRatingPointsForTournament(effectiveRows,t.tournament_type,t.rating_formula_version,{ratingGuarantee:t.rating_guarantee,placementPointsMultiplier:t.placement_points_multiplier,scoringRulesVersion,ratingPlaces:frozen?.rating_places},isRatingEligibleTournament(t));
 const finalRating=allocation?addPkoRatingPoints(rating.results,allocation):rating.results;
 if(await postgresCompletionFingerprint(id)!==fingerprint)throw new OperationsError("Данные изменились; повторите предварительный расчёт",409);
 return {fingerprint,rows:effectiveRows,rating:finalRating,frozenPool:frozen?.rating_places.reduce((s,p)=>s+p.points,0)??null};
}
export async function completePostgresTournament(id:string,expectedFingerprint:string){
 const preview=await previewPostgresCompletion(id);
 if(preview.fingerprint!==expectedFingerprint)throw new OperationsError("Предварительный расчёт устарел; проверьте свежие данные",409);
 await saveTournamentResults(id,preview.rows.map(row=>{
  const r=preview.rating.find(r=>r.player_id===row.player_id)!;
  return {...row,reentries:row.entries,rating_points:r.rating_points,participation_points:r.participation_points,knockout_points:r.knockout_points,boss_bounty_points:r.boss_bounty_points,itm_points:r.itm_points};
 }),preview.fingerprint);
 const clock=await finishPokerClockTournament(id);
 return {ok:true,completedCount:preview.rows.length,pokerClockSync:{status:clock.status}};
}
