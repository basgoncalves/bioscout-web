/* Words used only on the profile page, in the app's three languages. Everything that already had a
 * name keeps coming from i18n.js; this holds what the page gained in build 388. */
import { getLang } from "./i18n.js";
const T = {
  en: { start: "Get started", startSub: "{n} of {m} done", stBody: "Add your height and date of birth", stWeight: "Log your weight",
        stGoal: "Choose a goal", stTrain: "Record your first movement", goal: "Goal", change: "Change", toGo: "{kg} kg to go", there: "You're there",
        by: "by {date}", month: "Month", week: "Week", today: "Today", none: "Nothing yet", mood: "Mood", more: "More",
        app: "App", years: "{n} years", openNote: "Tap to open", progress: "Progress", sleepNone: "Not logged", summary: "Full summary",
        monthLine: "{n} sessions this month", monthLine1: "1 session this month", planned: "Planned", entries: "{n} entries", entries1: "1 entry",
        prevWeek: "Previous week", nextWeek: "Next week",
        mAdd: "+ Track something else", mEdit: "Change this", mNew: "Track something", mChange: "Change", mName: "What do you want to track?", mNameEx: "e.g. Vitamins", mIcon: "Icon", mUpload: "Use my own picture", mColour: "Colour", mUnit: "Unit (optional)", mUnitEx: "e.g. g, min, pages", mStep: "One tap adds", mGoal: "Daily goal (optional)", mPreview: "Preview", mDel: "Delete", mDelSure: "Tap again to delete it and its history", mBadImg: "That picture could not be read. Try a PNG or JPG.", mNoSave: "It couldn't be saved. You can have up to 20, and this device needs free space.", mNoName: "Give it a name first.", mMean: "{v} a day on average, over {n} days logged", mMean1: "{v}, on 1 day logged" },
  pt: { start: "Para começar", startSub: "{n} de {m} feitos", stBody: "Indique a altura e a data de nascimento", stWeight: "Registe o seu peso",
        stGoal: "Escolha um objetivo", stTrain: "Grave o primeiro movimento", goal: "Objetivo", change: "Alterar", toGo: "Faltam {kg} kg", there: "Já lá chegou",
        by: "até {date}", month: "Mês", week: "Semana", today: "Hoje", none: "Ainda nada", mood: "Disposição", more: "Mais",
        app: "Aplicação", years: "{n} anos", openNote: "Toque para abrir", progress: "Progresso", sleepNone: "Sem registo", summary: "Resumo completo",
        monthLine: "{n} sessões este mês", monthLine1: "1 sessão este mês", planned: "Planeado", entries: "{n} entradas", entries1: "1 entrada",
        prevWeek: "Semana anterior", nextWeek: "Semana seguinte",
        mAdd: "+ Registar outra coisa", mEdit: "Alterar", mNew: "Registar algo", mChange: "Alterar", mName: "O que quer registar?", mNameEx: "ex.: Vitaminas", mIcon: "Ícone", mUpload: "Usar a minha imagem", mColour: "Cor", mUnit: "Unidade (opcional)", mUnitEx: "ex.: g, min, páginas", mStep: "Cada toque soma", mGoal: "Objetivo diário (opcional)", mPreview: "Pré-visualização", mDel: "Eliminar", mDelSure: "Toque de novo para eliminar com o histórico", mBadImg: "Não foi possível ler a imagem. Experimente PNG ou JPG.", mNoSave: "Não foi possível guardar. Pode ter até 20, e este dispositivo precisa de espaço livre.", mNoName: "Dê-lhe primeiro um nome.", mMean: "{v} por dia em média, em {n} dias registados", mMean1: "{v}, em 1 dia registado" },
  de: { start: "Los geht's", startSub: "{n} von {m} erledigt", stBody: "Größe und Geburtsdatum eintragen", stWeight: "Gewicht eintragen",
        stGoal: "Ziel wählen", stTrain: "Erste Bewegung aufnehmen", goal: "Ziel", change: "Ändern", toGo: "Noch {kg} kg", there: "Ziel erreicht",
        by: "bis {date}", month: "Monat", week: "Woche", today: "Heute", none: "Noch nichts", mood: "Stimmung", more: "Mehr",
        app: "App", years: "{n} Jahre", openNote: "Zum Öffnen tippen", progress: "Fortschritt", sleepNone: "Nicht erfasst", summary: "Ganze Übersicht",
        monthLine: "{n} Einheiten diesen Monat", monthLine1: "1 Einheit diesen Monat", planned: "Geplant", entries: "{n} Einträge", entries1: "1 Eintrag",
        prevWeek: "Vorherige Woche", nextWeek: "Nächste Woche",
        mAdd: "+ Etwas anderes erfassen", mEdit: "Ändern", mNew: "Etwas erfassen", mChange: "Ändern", mName: "Was möchten Sie erfassen?", mNameEx: "z. B. Vitamine", mIcon: "Symbol", mUpload: "Eigenes Bild verwenden", mColour: "Farbe", mUnit: "Einheit (optional)", mUnitEx: "z. B. g, min, Seiten", mStep: "Ein Tipp zählt", mGoal: "Tagesziel (optional)", mPreview: "Vorschau", mDel: "Löschen", mDelSure: "Noch einmal tippen, um es samt Verlauf zu löschen", mBadImg: "Das Bild konnte nicht gelesen werden. Versuchen Sie PNG oder JPG.", mNoSave: "Das konnte nicht gespeichert werden. Möglich sind bis zu 20, und das Gerät braucht freien Speicher.", mNoName: "Geben Sie zuerst einen Namen ein.", mMean: "{v} pro Tag im Schnitt, an {n} erfassten Tagen", mMean1: "{v}, an 1 erfassten Tag" },
};
export function pt(key, vars = {}) {
  let l = "en"; try { l = getLang(); } catch { /* tests */ }
  const s = (T[l] || T.en)[key] ?? T.en[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? vars[k] : ""));
}
export const PROFILE_LANGS = Object.keys(T), PROFILE_KEYS = T;
