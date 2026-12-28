/* The nine questions of the RGB Health assessment, asked here too: three on sleep, three on food, three on everyday
 * movement, each answer worth 0 to 3, so every area is a score out of 9. The words are the RGB Health app's own
 * (bgb-health site/text.js); change them there first. Pure: answers in, the same shape as an imported result out. */
import { getLang } from "./i18n.js";
const T = {
  en: {
    q: [["How long do you usually sleep?",["Less than 6 hours",0],["6 to 7 hours",1],["7 to 9 hours",3],["More than 9 hours",2]],["How many vegetables and fruits did you eat yesterday?",["None or one",0],["Two or three",1],["Four",2],["Five or more",3]],["How much do you walk on a normal day?",["Less than 15 minutes",0],["15 to 30 minutes",1],["30 to 60 minutes",2],["More than an hour",3]],["Do you always get up at the same time?",["Mostly yes",3],["Only during the week",2],["Almost never",1],["I don't have a routine",0]],["How often do you eat meat, fish, eggs or beans?",["Rarely",0],["A few times a week",1],["Once a day",2],["Twice a day or more",3]],["How often do you lift weights?",["Never",0],["Now and then",1],["Once a week",2],["Twice a week or more",3]],["How often do you wake up feeling rested?",["Almost never",0],["Some days",1],["Most days",2],["Nearly every day",3]],["How often do you eat wholegrain bread, oats or brown rice?",["Hardly ever",0],["Once or twice a week",1],["Most days",2],["Every day",3]],["What is your work mostly like?",["Sitting",1],["Standing",2],["Light physical work",3],["Heavy physical work",2]]],
    fb: [["You sleep about as long as most adults need.","Go to bed 20 minutes earlier this week."],["You get your five a day.","Add one portion of vegetables to dinner."],["You walk a lot on a normal day.","Add a ten-minute walk after one meal."],["You keep a steady rhythm.","Get up within the same hour every day, weekends too."],["You eat protein more than once a day.","Add eggs, fish, yoghurt or beans to one more meal."],["You lift weights twice a week.","Plan two short strength sessions. Squats to a chair count."],["You wake up rested.","Get some daylight within an hour of waking."],["Wholegrain is a daily habit.","Swap white bread, rice or pasta for wholegrain once."],["Your work keeps you moving.",""]],
    keep: "Keep doing what you do.",
    long: "If you sleep long and still feel tired, mention it to a doctor.",
    job: ["Stand up once an hour while you work.","Sit down for a few minutes every couple of hours.","","Plan easy days after the heaviest ones."],
    iss: [["Insomnia","Waking up at night","Waking up tired","Snoring","Shift work"],["Unhealthy eating","Overweight","Low energy","Cravings","Digestion"],["Back pain","Knee pain","Shoulder pain","Hip pain","Foot or ankle pain","Neck pain"]],
    ih: "What bothers you most?",
    pre: "",
    hurt: "Skip anything that hurts.",
    snore: "Snoring and waking up tired together are worth mentioning to a doctor.",
    rt: ["Sleep per night","Protein-rich food"],
    rr: ["7 to 9 hours","2 to 3 times a day (0.83 g per kg of body weight)"],
    ref: "Reference" },
  pt: {
    q: [["Quanto tempo costuma dormir?",["Menos de 6 horas",0],["6 a 7 horas",1],["7 a 9 horas",3],["Mais de 9 horas",2]],["Quantas porções de legumes e fruta comeu ontem?",["Nenhuma ou uma",0],["Duas ou três",1],["Quatro",2],["Cinco ou mais",3]],["Quanto anda a pé num dia normal?",["Menos de 15 minutos",0],["15 a 30 minutos",1],["30 a 60 minutos",2],["Mais de uma hora",3]],["Levanta-se sempre à mesma hora?",["Quase sempre",3],["Só durante a semana",2],["Quase nunca",1],["Não tenho rotina",0]],["Com que frequência come carne, peixe, ovos ou feijão?",["Raramente",0],["Algumas vezes por semana",1],["Uma vez por dia",2],["Duas vezes por dia ou mais",3]],["Com que frequência levanta pesos?",["Nunca",0],["De vez em quando",1],["Uma vez por semana",2],["Duas vezes por semana ou mais",3]],["Com que frequência acorda com a sensação de ter descansado?",["Quase nunca",0],["Alguns dias",1],["A maioria dos dias",2],["Quase todos os dias",3]],["Com que frequência come pão integral, aveia ou arroz integral?",["Quase nunca",0],["Uma ou duas vezes por semana",1],["Quase todos os dias",2],["Todos os dias",3]],["Como é sobretudo o seu trabalho?",["Sentado",1],["De pé",2],["Trabalho físico leve",3],["Trabalho físico pesado",2]]],
    fb: [["Dorme mais ou menos o que a maioria dos adultos precisa.","Deite-se 20 minutos mais cedo esta semana."],["Come as cinco porções por dia.","Junte uma porção de legumes ao jantar."],["Anda bastante num dia normal.","Junte uma caminhada de dez minutos depois de uma refeição."],["Mantém um ritmo regular.","Levante-se sempre dentro da mesma hora, também ao fim de semana."],["Come proteína mais do que uma vez por dia.","Junte ovos, peixe, iogurte ou feijão a mais uma refeição."],["Levanta pesos duas vezes por semana.","Planeie dois treinos de força curtos. Agachar até uma cadeira conta."],["Acorda com a sensação de ter descansado.","Apanhe luz do dia na primeira hora depois de acordar."],["Os cereais integrais são um hábito diário.","Troque uma vez o pão, arroz ou massa branca por integral."],["O seu trabalho mantém-no em movimento.",""]],
    keep: "Continue como está.",
    long: "Se dorme muito e continua com cansaço, fale com um médico.",
    job: ["Levante-se uma vez por hora enquanto trabalha.","Sente-se uns minutos de duas em duas horas.","","Planeie dias leves depois dos mais pesados."],
    iss: [["Insónia","Acordar durante a noite","Acordar com cansaço","Ressonar","Trabalho por turnos"],["Alimentação pouco saudável","Excesso de peso","Pouca energia","Desejos","Digestão"],["Dor nas costas","Dor no joelho","Dor no ombro","Dor na anca","Dor no pé ou tornozelo","Dor no pescoço"]],
    ih: "O que mais o incomoda?",
    pre: "",
    hurt: "Salte tudo o que doer.",
    snore: "Ressonar e acordar com cansaço, em conjunto, é algo a referir a um médico.",
    rt: ["Sono por noite","Alimentos com proteína"],
    rr: ["7 a 9 horas","2 a 3 vezes por dia (0,83 g por kg de peso)"],
    ref: "Referência" },
  de: {
    q: [["Wie lange schlafen Sie normalerweise?",["Weniger als 6 Stunden",0],["6 bis 7 Stunden",1],["7 bis 9 Stunden",3],["Mehr als 9 Stunden",2]],["Wie viele Portionen Gemüse und Obst haben Sie gestern gegessen?",["Keine oder eine",0],["Zwei oder drei",1],["Vier",2],["Fünf oder mehr",3]],["Wie viel gehen Sie an einem normalen Tag zu Fuß?",["Weniger als 15 Minuten",0],["15 bis 30 Minuten",1],["30 bis 60 Minuten",2],["Mehr als eine Stunde",3]],["Stehen Sie immer zur selben Zeit auf?",["Meistens ja",3],["Nur unter der Woche",2],["Fast nie",1],["Ich habe keine Routine",0]],["Wie oft essen Sie Fleisch, Fisch, Eier oder Bohnen?",["Selten",0],["Ein paar Mal pro Woche",1],["Einmal am Tag",2],["Zweimal am Tag oder öfter",3]],["Wie oft trainieren Sie mit Gewichten?",["Nie",0],["Ab und zu",1],["Einmal pro Woche",2],["Zweimal pro Woche oder öfter",3]],["Wie oft wachen Sie erholt auf?",["Fast nie",0],["An manchen Tagen",1],["An den meisten Tagen",2],["Fast jeden Tag",3]],["Wie oft essen Sie Vollkornbrot, Haferflocken oder Naturreis?",["Kaum",0],["Ein- bis zweimal pro Woche",1],["An den meisten Tagen",2],["Jeden Tag",3]],["Wie ist Ihre Arbeit überwiegend?",["Im Sitzen",1],["Im Stehen",2],["Leichte körperliche Arbeit",3],["Schwere körperliche Arbeit",2]]],
    fb: [["Sie schlafen etwa so lange, wie die meisten Erwachsenen brauchen.","Gehen Sie diese Woche 20 Minuten früher ins Bett."],["Sie schaffen fünf Portionen am Tag.","Essen Sie zum Abendessen eine Portion Gemüse mehr."],["Sie gehen an einem normalen Tag viel zu Fuß.","Gehen Sie nach einer Mahlzeit zehn Minuten spazieren."],["Sie haben einen regelmäßigen Rhythmus.","Stehen Sie jeden Tag innerhalb derselben Stunde auf, auch am Wochenende."],["Sie essen mehr als einmal am Tag Eiweiß.","Ergänzen Sie eine weitere Mahlzeit um Eier, Fisch, Joghurt oder Bohnen."],["Sie trainieren zweimal pro Woche mit Gewichten.","Planen Sie zwei kurze Krafteinheiten. Kniebeugen zum Sessel zählen."],["Sie wachen erholt auf.","Holen Sie sich in der ersten Stunde nach dem Aufwachen Tageslicht."],["Vollkorn gehört bei Ihnen täglich dazu.","Nehmen Sie einmal Vollkorn statt Weißbrot, weißem Reis oder hellen Nudeln."],["Ihre Arbeit hält Sie in Bewegung.",""]],
    keep: "Machen Sie weiter so.",
    long: "Wenn Sie lange schlafen und trotzdem müde sind, sprechen Sie es ärztlich an.",
    job: ["Stehen Sie bei der Arbeit einmal pro Stunde auf.","Setzen Sie sich alle paar Stunden für einige Minuten hin.","","Planen Sie nach den schwersten Tagen leichte ein."],
    iss: [["Schlaflosigkeit","Nachts aufwachen","Müde aufwachen","Schnarchen","Schichtarbeit"],["Ungesundes Essen","Übergewicht","Wenig Energie","Heißhunger","Verdauung"],["Rücken","Knie","Schulter","Hüfte","Fuß oder Knöchel","Nacken"]],
    ih: "Was stört Sie am meisten?",
    pre: "Schmerzen: ",
    hurt: "Lassen Sie alles aus, was wehtut.",
    snore: "Schnarchen und müdes Aufwachen zusammen sollten Sie ärztlich ansprechen.",
    rt: ["Schlaf pro Nacht","Eiweißreiches Essen"],
    rr: ["7 bis 9 Stunden","2- bis 3-mal am Tag (0,83 g pro kg Körpergewicht)"],
    ref: "Referenz" }
};
export const HEALTH_WORDS = T;
const words = (lang) => { let l = lang; if (!l) try { l = getLang(); } catch { /* tests */ } return T[l] || T.en; };
export const emptyHealth = () => ({ p: Array(9).fill(null), x: [[], [], []] });

/** Area 0-2: its questions as [index, text, [answers]], and its list of complaints. */
export function healthArea(k, lang) {
  const S = words(lang);
  return { title: S.ih, list: S.iss[k], q: [k, k + 3, k + 6].map((i) => [i, S.q[i][0], S.q[i].slice(1).map((o) => o[0])]) };
}
const value = (S, h, i) => S.q[i][h.p[i] + 1]?.[1] ?? null;

/** Score, answers and advice per area; an area with a question still open has score null. */
export function healthResult(h, now = Date.now(), lang) {
  const S = words(lang), s = [], k = [], r = [];
  for (let n = 0; n < 3; n++) {
    const ix = [n, n + 3, n + 6], a = ix.map((i) => (h?.p?.[i] == null ? null : value(S, h, i)));
    if (a.includes(null)) { s.push(null); k.push(["", "", ""]); if (n < 2) r.push(["", "", ""]); continue; }
    s.push(a[0] + a[1] + a[2]);
    const hi = a.indexOf(3), lo = a.indexOf(Math.min(...a)), q = ix[lo], x = [...(h.x?.[n] || [])].sort((p, z) => p - z);
    const said = x.length ? (n === 2 ? S.pre : "") + x.map((i) => S.iss[n][i]).filter(Boolean).join(", ") + "."
      + (n === 0 && x.includes(2) && x.includes(3) ? " " + S.snore : "") + (n === 2 ? " " + S.hurt : "") : "";
    k.push([said, hi < 0 ? "" : S.fb[ix[hi]][0], a[lo] === 3 ? S.keep : q === 0 && a[lo] === 2 ? S.long : q === 8 ? S.job[h.p[8]] : S.fb[q][1]]);
    if (n < 2) { const i = n ? 4 : 0; r.push([S.rt[n], S.q[i][h.p[i] + 1][0], S.ref + ": " + S.rr[n]]); }
  }
  return { v: 1, t: now, h: "", p: "", s, k, r, m: null };
}

const DAY = 864e5;
/** What earlier imports put on the page: per area, and for the squat, the newest one brought in since the last
 *  finished assessment (or since "start a new one"), at most 90 days old. */
export function importedFor(list, current, now = Date.now()) {
  const own = list.filter((a) => !a.rgb && a.finished).map((a) => a.finished);
  const cut = [...own, current?.restarted ? current.started : ""].sort().pop() || "";
  const rs = list.filter((a) => a.rgb && String(a.u || a.finished) > cut && now - a.rgb.t < 90 * DAY).map((a) => a.rgb).sort((a, b) => b.t - a.t);
  return { area: [0, 1, 2].map((i) => rs.find((r) => r.s[i] != null) || null), squat: rs.find((r) => r.m) || null };
}

/** Everything on the page as one result: answered here, else imported. Null when there is nothing. */
export function mergedHealth(h, imp, now = Date.now(), lang) {
  const r = healthResult(h, now, lang);
  for (let i = 0; i < 3; i++) if (r.s[i] == null && imp.area[i]) { r.s[i] = imp.area[i].s[i]; r.k[i] = imp.area[i].k[i]; if (i < 2) r.r[i] = imp.area[i].r[i]; }
  r.m = imp.squat?.m || null;
  return r.m || r.s.some((x) => x != null) ? r : null;
}
