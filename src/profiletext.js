/* Words used only on the profile page, in the app's three languages. Everything that already had a
 * name keeps coming from i18n.js; this holds what the page gained in build 388. */
import { getLang } from "./i18n.js";
const T = {
  en: { start: "Get started", startSub: "{n} of {m} done", stBody: "Add your height and date of birth", stWeight: "Log your weight",
        stGoal: "Choose a goal", stTrain: "Record your first movement", goal: "Goal", change: "Change", toGo: "{kg} kg to go", there: "You're there",
        by: "by {date}", month: "Month", week: "Week", today: "Today", none: "Nothing yet", mood: "Mood", more: "More",
        app: "App", years: "{n} years", openNote: "Tap to open", progress: "Progress", sleepNone: "Not logged", summary: "Full summary",
        monthLine: "{n} sessions this month", monthLine1: "1 session this month", planned: "Planned", entries: "{n} entries", entries1: "1 entry",
        prevWeek: "Previous week", nextWeek: "Next week" },
  pt: { start: "Para começar", startSub: "{n} de {m} feitos", stBody: "Indique a altura e a data de nascimento", stWeight: "Registe o seu peso",
        stGoal: "Escolha um objetivo", stTrain: "Grave o primeiro movimento", goal: "Objetivo", change: "Alterar", toGo: "Faltam {kg} kg", there: "Já lá chegou",
        by: "até {date}", month: "Mês", week: "Semana", today: "Hoje", none: "Ainda nada", mood: "Disposição", more: "Mais",
        app: "Aplicação", years: "{n} anos", openNote: "Toque para abrir", progress: "Progresso", sleepNone: "Sem registo", summary: "Resumo completo",
        monthLine: "{n} sessões este mês", monthLine1: "1 sessão este mês", planned: "Planeado", entries: "{n} entradas", entries1: "1 entrada",
        prevWeek: "Semana anterior", nextWeek: "Semana seguinte" },
  de: { start: "Los geht's", startSub: "{n} von {m} erledigt", stBody: "Größe und Geburtsdatum eintragen", stWeight: "Gewicht eintragen",
        stGoal: "Ziel wählen", stTrain: "Erste Bewegung aufnehmen", goal: "Ziel", change: "Ändern", toGo: "Noch {kg} kg", there: "Ziel erreicht",
        by: "bis {date}", month: "Monat", week: "Woche", today: "Heute", none: "Noch nichts", mood: "Stimmung", more: "Mehr",
        app: "App", years: "{n} Jahre", openNote: "Zum Öffnen tippen", progress: "Fortschritt", sleepNone: "Nicht erfasst", summary: "Ganze Übersicht",
        monthLine: "{n} Einheiten diesen Monat", monthLine1: "1 Einheit diesen Monat", planned: "Geplant", entries: "{n} Einträge", entries1: "1 Eintrag",
        prevWeek: "Vorherige Woche", nextWeek: "Nächste Woche" },
};
export function pt(key, vars = {}) {
  let l = "en"; try { l = getLang(); } catch { /* tests */ }
  const s = (T[l] || T.en)[key] ?? T.en[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? vars[k] : ""));
}
export const PROFILE_LANGS = Object.keys(T), PROFILE_KEYS = T;
