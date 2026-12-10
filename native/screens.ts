import { bindings } from "starhermit:input";
import { localizedStyle as __l10nStyle } from "./l10n/font.ts";
import { localizedDrawOptions as __l10nDrawOptions } from "./l10n/font.ts";
// localization-runtime:attached
import { openLocalizedOptions as __l10nOptions } from "./l10n/menu.ts";
// The browser build's DOM shell (index.html + js/ui.js) as starhermit:ui,
// built every frame: the top bar (the game's name, the status line — the
// account and sync state on the title, the turn, rolls left, round and table
// in play, the blizzard clock — and the Pause / Help / Settings buttons), the
// scorecard rail (the current player's card with each open category's
// preview, the legal ones marked ◆, the upper/bonus/lower totals and the
// upper-bonus meter), the table rail (the seats and their totals, the
// Actions stack), the stage over the 3D table (the lesson banner, the action
// tray, the dice tray, the 3-2-1 countdown), the overlays (the title over the
// lodge key art; Practice, Learn, Journey, Challenges, Help & Rules,
// Settings, Profile & Scores, Paused, Results and confirmations) and the
// toast and sound captions. The browser's media queries are layouts picked
// by the window's logical size: wide (≥ 1024 px: the rails beside the
// stage), narrow portrait (the rails are drawers behind the Card / Table
// buttons, a thumb tray of Roll / Hint / Undo at the bottom, the dice above
// it), narrow landscape (drawers, the dice in a column at the right, the
// tray at the bottom left); the left-handed option swaps the drawer buttons.
// The browser build's DOM shell (index.html + js/ui.js) as starhermit:ui,
// built every frame: the top bar (the game's name, the status line — the
// account and sync state on the title, the turn, rolls left, round and table
// in play, the blizzard clock — and the Pause / Help / Settings buttons), the
// scorecard rail (the current player's card with each open category's
// preview, the legal ones marked ◆, the upper/bonus/lower totals and the
// upper-bonus meter), the table rail (the seats and their totals, the
// Actions stack), the stage over the 3D table (the lesson banner, the action
// tray, the dice tray, the 3-2-1 countdown), the overlays (the title over the
// lodge key art; Practice, Learn, Journey, Challenges, Help & Rules,
// Settings, Profile & Scores, Paused, Results and confirmations) and the
// toast and sound captions. The browser's media queries are layouts picked
// by the window's logical size: wide (≥ 1024 px: the rails beside the
// stage), narrow portrait (the rails are drawers behind the Card / Table
// buttons, a thumb tray of Roll / Hint / Undo at the bottom, the dice above
// it), narrow landscape (drawers, the dice in a column at the right, the
// tray at the bottom left); the left-handed option swaps the drawer buttons.
import { clipboard, frame, quit, strings } from "starhermit:engine";
import { player } from "starhermit:platform";
import { bindingLabel, requestRebind } from "starhermit:input";
import * as draw from "starhermit:draw";
import * as ui from "starhermit:ui";
import { CHALLENGES, CONTENT_VERSION, JOURNEY, LESSONS, PRACTICE_DIFFICULTIES, THEMES, TRAILS, findContent } from "../js/content.js";
import { ALL_CATEGORIES, CATEGORIES, cardTotals, enabledCategories, isFeverRound, listLegalActions, previewScores } from "../js/rules.js";
import { CARDS, getCard } from "../js/cards.js";
import { scoreValue } from "../js/ai.js";
import { ACHIEVEMENTS } from "../js/progress.js";
import { N, T } from "./i18n.ts";
import * as platform from "./platform.ts";
import * as online from "./online.ts";
import * as render from "./render.ts";
import {
  app, closeModal, copyInvite, dailyDef, defTitle, giveUp, humanTurn, leaderboardLine, leaveTable, loadBoard, mySeat, nextStage, now, openLobby, openModal, openOnlineTable,
  options, playAgain, playerName, practice, results, resumeSaved, resumeTable, startQuick, createScorecard, session, setGuestName, showTitle, signIn, startContent,
  statusLine, syncLabel, theme, toast, togglePause, topModal, tryHint, tryHold, tryRoll, tryScore, tryUndo, type ArchivedResult, type Def, type Modal, type State,
} from "./main.ts";
import { lightTheme } from "./style.ts";

// ------------------------------------------------------------------ layout
interface Layout { lw: number; lh: number; sc: number; ox: number; oy: number; wide: boolean; portrait: boolean; phone: boolean; short: boolean }
function layoutNow(): Layout {
  const v = ui.viewport!();
  const lw = Math.max(1, v.width), lh = Math.max(1, v.height);
  return { lw, lh, sc: v.scale, ox: v.x, oy: v.y, wide: lw >= 1024, portrait: lh >= lw, phone: lw < 560, short: lh < 500 };
}
const lastHeight = new Map<string, number>();
const pr = (): ui.UiPreferences => ui.preferences();
function textWidth(text: string, style: string | readonly string[], kind?: "button" | "heading"): number {
  return ui.measureText(text, { ...(kind ? { kind } : {}), style: typeof style === "string" ? style : [...style] }).width / pr().scale;
}
const buttonWidth = (text: string, style: readonly string[]): number => textWidth(text, style, "button") + 4;

interface Btn { id: string; text: string; tooltip?: string; style?: string[]; disabled?: boolean; act: () => void; width?: number }
const PLAIN = ["btn"];
/** A button `width` wide (null: its text's); a label too long for it wraps inside. */
function button(b: Btn, width: number | null = null): void {
  const style = b.style ?? PLAIN;
  const opts: ui.ButtonOptions = {};
  if (b.disabled) opts.disabled = true;
  if (b.tooltip) opts.tooltip = b.tooltip;
  const s: ui.Style = width != null ? { width } : {};
  if (width != null && buttonWidth(b.text, style) > width) {
    const inner = Math.max(20, width - 34);
    opts.content = () => { ui.style(__l10nStyle({ text: { align: "center" } })).paragraph(b.text, inner); };
  }
  if (ui.style(...__l10nStyle(style), __l10nStyle(s)).id(b.id).button(b.text, opts)) b.act();
}
/** Buttons at their own widths in rows that wrap at `width` (CSS flex-wrap). */
function flow(label: string, list: Btn[], width: number, justify: "start" | "center" | "end" = "center", gap = 8): void {
  ui.row(label, () => {
    for (const b of list) button(b, b.width ?? (buttonWidth(b.text, b.style ?? PLAIN) >= width ? width : null));
  }, { wrap: true, width, gap, justify, align: "center" });
}
/** Text up to `width` wide: one label when it fits, else a paragraph. */
function para(text: string, width: number, cls = "body", id?: string, center = false): void {
  if (!text) return;
  const styles: (string | ui.Style)[] = [cls];
  if (center) styles.push({ text: { align: "center" } });
  let u = ui.style(...__l10nStyle(styles));
  if (id) u = u.id(id);
  if (ui.measureText(text, { style: styles }).width / pr().scale <= width) u.label(text);
  else u.paragraph(text, width);
}
/** A label cut to `width` with an ellipsis after `lines` lines (CSS text-overflow). */
function clipped(cls: string, text: string, width: number, lines = 1, id?: string): void {
  let u = ui.style(__l10nStyle(cls), __l10nStyle({ width, text: { overflow: "ellipsis", maxLines: lines } }));
  if (id) u = u.id(id);
  u.label(text);
}
/** An image cover-fitted into a box with rounded corners (the panel colour while it loads). */
function art(id: string, path: string, w: number, h: number, radius: number): void {
  ui.id(id).widget("", {
    role: "none", size: { width: w, height: h },
    draw: (r) => draw.box(r.x, r.y, r.width, r.height, { background: [{ image: path, size: "cover" }, "#2c2016"], radius, border: { width: 1, color: "#ffffff1f" } }),
  });
}
/** A table cell `width` wide (the old <td>, text-align left or right). */
function cell(id: string, text: string, width: number, cls = "cell", right = false): void {
  ui.column(id, () => { ui.style(__l10nStyle(cls), __l10nStyle({ text: { overflow: "ellipsis" } })).label(text); }, { width, align: right ? "end" : "start", padding: right ? { start: 4 } : { end: 4 } });
}
const keyName = (action: string): string => (bindingLabel(action, "keyboard") || "—").replace(/^Arrow /, "").replace(/^Escape$/, "Esc");

// ------------------------------------------------------------------ the frame
function drawScreensImmediate(): void {
  const L = layoutNow();
  const f = frame();
  const t = theme();
  // The safe-area margins (the 3D table fills the window behind the UI).
  const sa = f.safeArea;
  if (sa.top > 0) draw.rect(0, 0, f.width, sa.top, t.page);
  if (sa.bottom > 0) draw.rect(0, f.height - sa.bottom, f.width, sa.bottom, t.wall);
  if (sa.left > 0) draw.rect(0, 0, sa.left, f.height, t.page);
  if (sa.right > 0) draw.rect(f.width - sa.right, 0, sa.right, f.height, t.page);
  const top = topBar(L);
  const rw = L.wide ? { l: 320, r: 300 } : { l: 0, r: 0 };
  const stage = { x: rw.l, y: top, w: Math.max(40, L.lw - rw.l - rw.r), h: Math.max(40, L.lh - top) };
  app.stage = { x: L.ox + stage.x, y: L.oy + stage.y, w: stage.w, h: stage.h };
  render.setStage(L.ox + stage.x, L.oy + stage.y, stage.w, stage.h, f.width / L.sc, f.height / L.sc);
  const st = app.hud ? session.state : null;
  if (L.wide) {
    rail("left", L, 0, top, rw.l, L.lh - top, st);
    rail("right", L, L.lw - rw.r, top, rw.r, L.lh - top, st);
  }
  if (st) stageHud(L, stage, st);
  if (app.modals.includes("title")) titlePage(L);
  dialogs(L);
  soundCaption(stage);
}

// ------------------------------------------------------------------ top bar
function topBar(L: Layout): number {
  const narrowPortrait = !L.wide && L.portrait;
  const r = ui.place("topbar", { anchor: "top-start", x: 0, y: 0 }, () => {
    ui.row("topbar-row", () => {
      if (!narrowPortrait) ui.style(__l10nStyle("game-title")).id("game-title").label("Five Dice");
      const n = app.hud ? 3 : 2;
      // The buttons and the 12 px gaps between status, spacer and each of them.
      const btns = n * 46 + (n + 1) * 12;
      const tw = Math.max(40, L.lw - 28.8 - btns - (narrowPortrait ? 0 : textWidth("Five Dice", "game-title") + 12) - 4);
      const text = app.hud ? hudStatus() : statusLine();
      if (narrowPortrait) {
        ui.column("status-col", () => { clipped("status-sm", text, tw, 2, "session-status"); }, { width: tw, spacing: 0 });
      } else ui.column("status-col", () => { clipped("status", text, tw, 1, "session-status"); }, { width: tw });
      ui.spacer();
      if (app.hud) {
        if (ui.style(__l10nStyle("icon-btn")).id("btn-pause").widget(T("Pause"), {
          role: "button", size: { width: 44, height: 44 },
          draw: (q, s) => {
            const k = s.scale;
            const c = s.colors.text;
            draw.rect(q.x + q.width / 2 - 6 * k, q.y + q.height / 2 - 8 * k, 3.2 * k, 16 * k, c);
            draw.rect(q.x + q.width / 2 + 2.8 * k, q.y + q.height / 2 - 8 * k, 3.2 * k, 16 * k, c);
          },
        }).activated) togglePause();
      }
      if (ui.style(__l10nStyle("icon-btn")).id("btn-help-top").button(T("Help"), { content: () => ui.label("?") })) { if (!topModal() || topModal() === "title") openModal("help"); }
      if (ui.style(__l10nStyle("icon-btn")).id("btn-settings-top").button(T("Settings"), { content: () => ui.label("⚙") })) { if (!topModal() || topModal() === "title") openModal("settings"); }
    }, { width: L.lw - 28.8, height: narrowPortrait ? 52 : 44, align: "center", spacing: 12 });
  }, { style: "topbar", width: L.lw });
  return r.height / L.sc;
}
function hudStatus(): string {
  const st = session.state!;
  const me = st.players[st.current]!;
  const vars = { name: playerName(me.name), rolls: st.rollsLeft, round: st.round, table: defTitle(session.def) };
  let s = me.isAI ? T("{name} (AI) to act · rolls left {rolls} · round {round} — {table}", vars)
    : (online.link.id ? mySeat() === st.current : me.name === "You") ? T("Your turn · rolls left {rolls} · round {round} — {table}", vars)
      : T("{name} to act · rolls left {rolls} · round {round} — {table}", vars);
  if (st.limits.totalMs != null) {
    const remain = Math.max(0, st.limits.totalMs - session.nowMs());
    s += ` · ${Math.floor(remain / 60000)}:${String(Math.floor(remain / 1000) % 60).padStart(2, "0")}`;
  }
  return s;
}

// ------------------------------------------------------------------ rails
function rail(side: "left" | "right", L: Layout, x: number, y: number, w: number, h: number, st: State | null, drawer = false): void {
  const key = `rail-${side}`;
  // A drawer keeps its top clear of the Card / Table buttons over it.
  const gap = drawer ? 50 : 0;
  ui.place(key, { anchor: "top-start", x, y }, () => ui.column(`${key}-col`, () => {
    if (!st) return;
    const inner = w - 22.4;
    const avail = h - 22.4 - gap;
    const ch = lastHeight.get(key) ?? 0;
    const scroll = ch > avail;
    const cw = inner - (scroll ? 12 : 0);
    if (gap) ui.column(`${key}-gap`, () => undefined, { height: gap, width: inner });
    const body = (): void => {
      const r = ui.column(`${key}-body`, () => (side === "left" ? scorecard(st, cw, avail) : tableRail(st, cw)), { width: cw, spacing: 0 });
      lastHeight.set(key, r.height / L.sc);
    };
    if (scroll) ui.scrollArea(`${key}-scroll`, { width: inner, height: avail }, body);
    else body();
  }, { style: `rail-${side}`, width: w, height: h, spacing: 0 }), { width: w });
}
/** The card shown: a lone human's own (also during rival turns), else the player to act. */
function viewerSeat(st: State): number {
  if (online.link.id) return st.current;
  const humans = st.players.map((p, i) => (p.isAI ? -1 : i)).filter((i) => i >= 0);
  return humans.length === 1 ? humans[0]! : st.current;
}
function scorecard(st: State, w: number, avail: number): void {
  const seat = viewerSeat(st);
  const me = st.players[seat]!;
  const rivalSeat = st.players.length === 2 && !online.link.id ? 1 - seat : -1;
  const rival = rivalSeat >= 0 ? st.players[rivalSeat]! : null;
  const legal = listLegalActions(st) as { scoreable: string[] };
  const previews = previewScores(st) as Record<string, number>;
  const canScore = seat === st.current && humanTurn() && st.hasRolled;
  const scoreable = new Set(legal.scoreable);
  const t = theme();
  const filled = Object.values(me.scores).filter((v) => v != null).length;
  const total = Object.keys(me.scores).length;
  const capText = (online.link.id ? mySeat() === st.current : me.name === "You" || !me.isAI && st.players.filter((p) => !p.isAI).length === 1)
    ? T("Your card — {filled}/{total} filled", { filled, total })
    : T("{name}'s card — {filled}/{total} filled", { name: playerName(me.name), filled, total });
  ui.column("card-cap", () => para(capText, w, "card-caption", "card-caption"), { width: w, padding: { bottom: 4.8 } });
  let section = "";
  const blocked = !!app.countdown;
  // Rows shrink (down to 24 px) so the whole card fits a short rail or drawer without scrolling.
  const categories = enabledCategories(st) as { id: string; name: string; desc: string; section: string }[];
  const card = getCard(st.card)!;
  const bingo = card.id === "bingo";
  const rowH = Math.max(24, Math.min(39, (avail - (bingo ? 230 : 150)) / categories.length));
  const compact = rowH < 34;
  let act: (() => void) | null = null;
  if (bingo) {
    for (let row = 0; row < 3; row++) {
      ui.row(`bingo-row-${row}`, () => {
        for (let col = 0; col < 3; col++) {
          const cat = categories[row * 3 + col]!;
          const mark = me.scores[cat.id];
          cell(`bingo-${row}-${col}`, `${bingoSlot(row * 3 + col)} ${mark == null ? "○" : mark > 0 ? "✓" : "×"}`, w / 3);
        }
      }, { width: w, spacing: 0 });
    }
  }
  for (const [index, cat] of categories.entries()) {
    if (cat.section !== section) {
      section = cat.section;
      ui.column(`sec-${section}`, () => ui.style(__l10nStyle("section-head")).label(section === "upper" ? T("Upper — face totals") : T("Lower — hands")), { width: w, padding: { top: compact ? 4 : 8, bottom: compact ? 2 : 4.5, start: 6.4 } });
    }
    const face = (cat as { face?: number }).face;
    const closed = me.scores[cat.id];
    const pv = previews[cat.id];
    const isLegal = canScore && scoreable.has(cat.id);
    const name = bingo ? `${bingoSlot(index)} · ${T(cat.name)}` : T(cat.name);
    // A legal row is named "Score Beams" and read on with its points and rule ("15 points. Total of 5s").
    const label = closed != null ? `${name} ${closed}` : isLegal ? T("Score {cat}", { cat: name })
      : `${name} — ${T(cat.desc)}${st.hasRolled ? "" : " " + T("(roll first)")}`;
    const res = ui.id(`cat-${cat.id}`).widget(label, {
      role: closed != null ? "none" : "button", size: { width: w, height: rowH }, disabled: closed == null && (!isLegal || blocked),
      description: isLegal ? `${T("{n} points", { n: pv ?? 0 })}. ${T(cat.desc)}` : T(cat.desc),
      draw: (q, s) => {
        const k = s.scale;
        const midY = q.y + q.height / 2 - 14.7 * 0.62 * k;
        const fs = 14.7 * k;
        if (closed != null) {
          draw.text(name, q.x + 6.4 * k, midY, __l10nDrawOptions({ size: fs, color: t.text + "a6" }));
          draw.text(String(closed), q.x + (rival ? q.width * 0.72 : q.width) - 6.4 * k, midY, __l10nDrawOptions({ size: fs, color: t.text + "a6", align: "end" }));
          if (rival) {
            const rv = rival.scores[cat.id];
            const fresh = app.lastRival?.cat === cat.id && app.lastRival.player === rivalSeat;
            if (fresh) draw.box(q.x + q.width * 0.74, q.y + 2 * k, q.width * 0.26 - 2 * k, q.height - 4 * k, { background: t.legal + "33", radius: 5.6 });
            draw.text(rv == null ? "·" : String(rv), q.x + q.width - 6.4 * k, midY, __l10nDrawOptions({ size: fs, color: fresh ? t.legal : t.text + "80", weight: fresh ? "700" : "400", align: "end" }));
          }
          return;
        }
        const btnW = st.card ? q.width : q.width * 0.72;
        if (isLegal && (s.hovered || s.focused)) draw.box(q.x, q.y + 2 * k, btnW, q.height - 4 * k, { background: String(lightTheme(t) ? "#00000014" : "#382a1c"), radius: 5.6 });
        const dim = isLegal ? t.text : t.text + "bf";
        draw.text(name, q.x + 6.4 * k, midY, __l10nDrawOptions({ size: fs, color: dim }));
        // Upper boxes say which face they total.
        if (face) draw.text(`(${face})`, q.x + btnW * 0.66 - 30 * k, midY, __l10nDrawOptions({ size: fs * 0.85, color: t.text + "a6", align: "end" }));
        draw.text(pv != null ? String(pv) : "·", q.x + (st.card ? btnW - 27 * k : btnW * 0.66), midY, __l10nDrawOptions({ size: fs, color: isLegal ? t.legal : dim, weight: isLegal ? "700" : "400", align: "end" }));
        if (rival) {
          const rv = rival.scores[cat.id];
          const fresh = app.lastRival?.cat === cat.id && app.lastRival.player === rivalSeat;
          draw.text(rv == null ? "·" : String(rv), q.x + q.width - 6.4 * k, midY, __l10nDrawOptions({ size: fs, color: fresh ? t.legal : t.text + "80", align: "end" }));
        }
        if (isLegal) draw.text("◆", q.x + btnW - 10 * k, midY, __l10nDrawOptions({ size: fs, color: t.legal, align: "end" }));
      },
    });
    if (res.activated && isLegal && !blocked) act = () => tryScore(cat.id);
  }
  const b = cardTotals(st, seat);
  ui.row("totals", () => {
    clipped("cell-strong", T("Upper {upper} · Bonus {bonus} · Lower {lower}", b), w - 70);
    ui.spacer();
    ui.style(__l10nStyle("cell-strong")).id("grand-total").label(`Σ ${b.grand}`);
  }, { style: "totals-row", width: w, align: "center", padding: { top: 6.4, bottom: 4.8, start: 6.4, end: 6.4 } });
  const bonus = bingo ? T("Bingo lines: {n} · +{bonus} points", { n: b.bonus / 10, bonus: b.bonus })
    : b.bonus ? T("Lodge bonus earned (+{n})", { n: b.bonus }) : T("Upper bonus: {n}/{target}", { n: b.upper, target: card.bonusAt });
  // Hidden where the enabled upper boxes cannot reach the bonus.
  const reach = categories.filter((c) => c.section === "upper").reduce((n, c) => n + ((c as { face?: number }).face ?? 0) * st.dice.length, 0);
  if (bingo || b.bonus || reach >= card.bonusAt) para(bonus, w, "bonus-meter", "bonus-meter");
  (act as (() => void) | null)?.();
}
const bingoSlot = (index: number): string => `${"ABC"[Math.floor(index / 3)]}${index % 3 + 1}`;
function tableRail(st: State, w: number): void {
  ui.column("rail-table", () => {
    ui.style(__l10nStyle("rail-h")).id("rail-table-h").label(T("Table"));
    const contest = online.link.view?.contest;
    if (contest) {
      for (const [index, entry] of contest.standings.entries()) {
        const mine = entry.player === contest.standing;
        para(`${index + 1}. ${mine ? T("You") : playerName(entry.name)} · ${T("{n} points", { n: entry.grand })}${entry.eliminated ? ` · ${T("Eliminated")}` : ""}`, w);
      }
      return;
    }
    st.players.forEach((pl, i) => {
      const b = cardTotals(st, i);
      const cur = i === st.current;
      ui.row(`pl-${i}`, () => {
        if (cur) ui.style(__l10nStyle("cell-me")).label("▶");
        clipped("cell", playerName(pl.name) + (pl.isAI ? " (AI)" : ""), w - 80);
        ui.spacer();
        ui.style(__l10nStyle("cell")).id(`pl-score-${i}`).label(String(b.grand));
      }, { style: cur ? "player-row-current" : "player-row", width: w, align: "center", spacing: 6 });
    });
  }, { width: w, spacing: 5.6 });
  // Wide windows already have every action in the tray under the dice.
  if (layoutNow().wide) return;
  ui.column("rail-actions", () => {
    ui.style(__l10nStyle("rail-h")).id("rail-actions-h").label(T("Actions"));
    for (const b of actionButtons(st, false)) button(b, w);
  }, { width: w, spacing: 8, padding: { top: 16 } });
}
function actionButtons(st: State, tray: boolean): Btn[] {
  const legal = listLegalActions(st) as { canRoll: boolean };
  const activeSeat = humanTurn();
  const canRoll = activeSeat && legal.canRoll && !app.countdown;
  const extra = tray ? ["btn-tray"] : [];
  const prefix = tray ? "tray" : "rail";
  return [
    { id: `${prefix}-roll`, text: T("Roll ({n})", { n: st.rollsLeft }), tooltip: canRoll ? T("Roll dice ({n} left)", { n: st.rollsLeft }) : T("Roll dice (unavailable)"),
      style: ["btn-primary", ...extra], disabled: !canRoll, act: tryRoll },
    { id: `${prefix}-hint`, text: T("Hint"), style: ["btn", ...extra], disabled: !activeSeat || !session.def?.assists?.hints, act: tryHint },
    { id: `${prefix}-undo`, text: T("Undo turn"), style: ["btn", ...extra], disabled: !!online.link.id || !session.undoAllowed(), act: tryUndo },
    { id: `${prefix}-pause`, text: T("Pause"), style: ["btn", ...extra], act: togglePause },
    { id: `${prefix}-leave`, text: T("Leave table"), style: ["btn", ...extra], act: leaveTable },
  ];
}

// ------------------------------------------------------------------ the stage
interface Rect { x: number; y: number; w: number; h: number }
function stageHud(L: Layout, stage: Rect, st: State): void {
  const narrow = !L.wide;
  const landscape = narrow && !L.portrait;
  // Lesson banner (top of the stage; below the drawer buttons on narrow windows).
  const step = session.currentLessonStep();
  const bank = humanTurn() ? st.players[st.current]!.bankedRolls ?? 0 : 0;
  const phase = isFeverRound(st) ? T("Fever Time · one extra roll per player") : "";
  const bankLabel = bank > 0 ? T("Extra rolls from your bank: {n}", { n: bank }) : "";
  const remaining = online.link.view?.deadline != null ? Math.max(0, online.link.view.deadline - platform.nowMs()) : null;
  const turnClock = remaining == null ? "" : T("Turn time left: {n}", {
    n: remaining >= 3600000 ? `${Math.ceil(remaining / 3600000)}h`
      : `${Math.floor(remaining / 60000)}:${String(Math.floor(remaining / 1000) % 60).padStart(2, "0")}`,
  });
  const connection = online.link.id && !online.link.ready ? T("Reconnecting…") : "";
  const contest = online.link.view?.contest;
  const contestText = contest ? contest.eliminated ? T("Eliminated in stage {n}", { n: contest.eliminated })
    : st.status === "finished" ? T("Card filled. Waiting for the field.")
    : T("Stage {n}/{total} · {players} players left", { n: contest.stage, total: contest.stages, players: contest.remaining }) : "";
  const heldFaces = st.dice.filter((_, i) => st.held[i]).join(", ");
  const actor = st.players[st.current]!;
  // The rival's keepers stay up for the whole step (a toast was gone before it could be read).
  const holdLine = !online.link.id && actor.isAI && heldFaces
    ? T("{name} holds {dice}", { name: playerName(actor.name), dice: heldFaces }) : "";
  const flashed = app.flash && now() < app.flash.until ? app.flash.text : "";
  const moment = holdLine || flashed;
  const bannerText = step ? T(step.text) : session.machine === "tutorial" ? T("Lesson complete — finish the table!")
    : [moment, phase, bankLabel, contestText, connection || turnClock].filter(Boolean).join(" · ");
  if (bannerText) {
    const bw = Math.min(stage.w * 0.92, 544);
    ui.place("lesson-banner", { anchor: "top-start", x: stage.x + (stage.w - bw) / 2, y: stage.y + (narrow ? 64 : 11.2) }, () => {
      ui.style(__l10nStyle("lesson-banner"), __l10nStyle({ text: { align: "center" } })).id("lesson-banner").paragraph(bannerText, bw - 32);
    }, { width: bw });
  }
  // Trays.
  const trayBtns = actionButtons(st, narrow && L.portrait).filter((b) => !(narrow && L.portrait) || !/-(pause|leave)$/.test(b.id));
  const trayW = Math.min(stage.w - 16, 720);
  const count = st.dice.length;
  let dieSize = Math.min(52, (trayW - (count - 1) * 8) / count);
  if (landscape) {
    const room = stage.h - 57.6 - 67.2;
    const columns = count > 5 ? 2 : 1;
    const rows = Math.ceil(count / columns);
    dieSize = Math.max(28, Math.min(56, room / rows - 4 - 18));
    const diceW = columns * dieSize + (columns - 1) * 8;
    // Dice column at the right; tray at the bottom left.
    ui.place("dice-tray", { anchor: "top-start", x: stage.x + stage.w - 9.6 - diceW - 8, y: stage.y + 57.6 }, () => {
      ui.column("dice-col", () => {
        for (let row = 0; row < rows; row++) {
          ui.row(`dice-row-${row}`, () => {
            for (let col = 0; col < columns; col++) die(row * columns + col, st, dieSize);
          }, { width: diceW, spacing: 8 });
        }
      }, { spacing: Math.max(3.2, (room - (dieSize + 18) * rows) / (rows - 1)), width: diceW, align: "center" });
    });
    const tw = Math.min(stage.w - diceW - 48, 640);
    const r = ui.place("action-tray", { anchor: "top-start", x: stage.x + 9.6, y: stage.y + stage.h - (lastHeight.get("action-tray") ?? 52) - 8 }, () => flow("action-tray-flow", trayBtns, tw, "start"));
    lastHeight.set("action-tray", r.height / L.sc);
  } else {
    const ah = lastHeight.get("action-tray") ?? 52;
    const trayBottom = narrow ? 14.4 : 92;
    const r = ui.place("action-tray", { anchor: "top-start", x: stage.x + (stage.w - trayW) / 2, y: stage.y + stage.h - trayBottom - ah }, () => flow("action-tray-flow", trayBtns, trayW, "center"));
    lastHeight.set("action-tray", r.height / L.sc);
    const diceW = count * dieSize + (count - 1) * 8;
    const diceBottom = narrow ? Math.max(131.2, 14.4 + ah + 30) : 12.8;
    ui.place("dice-tray", { anchor: "top-start", x: stage.x + (stage.w - diceW) / 2, y: stage.y + stage.h - diceBottom - dieSize - 18 }, () => {
      ui.row("dice-row", () => { for (let i = 0; i < count; i++) die(i, st, dieSize); }, { spacing: 8, align: "end", height: dieSize + 18 });
    });
  }
  // Quick picks: the best boxes for these dice, one tap each, without opening the card.
  const picks = quickPicks(st);
  if (picks.length && !app.drawer) {
    const pw = landscape ? Math.min(stage.w - 130, 560) : Math.min(stage.w - 16, 640);
    const ph = lastHeight.get("quick-picks") ?? 48;
    const dy = landscape ? stage.y + stage.h - (lastHeight.get("action-tray") ?? 52) - ph - 16
      : !narrow ? stage.y + stage.h - 92 - (lastHeight.get("action-tray") ?? 52) - ph - 10
      : stage.y + stage.h - (narrow ? Math.max(131.2, 14.4 + (lastHeight.get("action-tray") ?? 52) + 30) : 12.8) - dieSize - 18 - ph - 10;
    const r = ui.place("quick-picks", { anchor: "top-start", x: landscape ? stage.x + 9.6 : stage.x + (stage.w - pw) / 2, y: dy },
      () => flow("quick-picks-flow", picks, pw, landscape ? "start" : "center"));
    lastHeight.set("quick-picks", r.height / L.sc);
  }
  // Narrow windows keep every seat's total on the table (wide ones have the Table rail).
  if (narrow && !app.drawer && !online.link.view?.contest) {
    const line = st.players.map((pl, i) => `${i === st.current ? "▶ " : ""}${playerName(pl.name)} ${cardTotals(st, i).grand}`).join("   ");
    const lw = Math.min(stage.w - 16, 420, textWidth(line, "caption") + 8);
    ui.place("score-line", { anchor: "top-start", x: stage.x + (stage.w - lw - 20) / 2, y: stage.y + (bannerText ? 120 : 58) }, () => ui.row("score-line-row", () => {
      clipped("caption", line, lw, 1, "score-line-text");
    }, { style: "caption-box", align: "center" }));
  }
  // Drawers (narrow windows): the rails behind the Card / Table buttons.
  if (narrow) {
    const dw = Math.min(L.lw * 0.85, 320);
    if (app.drawer === "left") rail("left", L, stage.x, stage.y, dw, stage.h, st, true);
    if (app.drawer === "right") rail("right", L, stage.x + stage.w - dw, stage.y, dw, stage.h, st, true);
    const swap = options.leftHanded;
    const cardW = buttonWidth(T("Card"), ["drawer-toggle"]), tableW = buttonWidth(T("Table"), ["drawer-toggle"]);
    const cx = swap ? stage.x + stage.w - 9.6 - cardW : stage.x + 9.6;
    const tx = swap ? stage.x + 9.6 : stage.x + stage.w - 9.6 - tableW;
    ui.place("drawer-left-toggle", { anchor: "top-start", x: cx, y: stage.y + 9.6 }, () => {
      if (ui.style(__l10nStyle("drawer-toggle")).id("drawer-left-toggle").button(T("Card"))) app.drawer = app.drawer === "left" ? null : "left";
    });
    ui.place("drawer-right-toggle", { anchor: "top-start", x: tx, y: stage.y + 9.6 }, () => {
      if (ui.style(__l10nStyle("drawer-toggle")).id("drawer-right-toggle").button(T("Table"))) app.drawer = app.drawer === "right" ? null : "right";
    });
  }
  if (app.countdown != null) {
    const size = Math.max(48, Math.min(L.lw * 0.12, 96));
    ui.place("countdown", { anchor: "top-start", x: stage.x + stage.w / 2 - size * 0.4, y: stage.y + stage.h / 2 - size * 0.7 }, () => ui.style(__l10nStyle("countdown"), __l10nStyle({ text: { size } })).id("countdown").label(String(app.countdown)));
  }
}
/** Up to three open boxes that score now, best first by value; upper boxes name their face. */
function quickPicks(st: State): Btn[] {
  if (!humanTurn() || !st.hasRolled || app.countdown || st.card === "bingo") return [];
  const previews = previewScores(st) as Record<string, number>;
  const categories = enabledCategories(st) as { id: string; name: string; face?: number }[];
  // Nothing scores after the last roll: the least costly boxes to cross out.
  const none = !categories.some((c) => (previews[c.id] ?? 0) > 0);
  if (none && st.rollsLeft > 0) return [];
  return categories.filter((c) => (none ? previews[c.id] != null : (previews[c.id] ?? 0) > 0))
    .map((c) => ({ c, value: scoreValue(st, c.id, previews[c.id]!) as number }))
    .sort((a, b) => b.value - a.value).slice(0, 3)
    .map(({ c }, i) => ({ id: `pick-${i}`, text: `${T(c.name)}${c.face ? ` (${c.face})` : ""}  +${previews[c.id]}`, style: [i ? "btn" : "btn-primary"], act: () => tryScore(c.id) }));
}
const PIPS: Record<number, [number, number][]> = {
  1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [-1, 1], [1, -1], [1, 1]],
  5: [[-1, -1], [-1, 1], [0, 0], [1, -1], [1, 1]], 6: [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 0], [1, 1]],
};
/** One die button of the tray (ui.js renderDiceTray): its face, raised and labelled HELD while held. */
function die(i: number, st: State, size: number): void {
  const v = st.dice[i]!;
  const held = !!st.held[i];
  const legal = listLegalActions(st) as { holdable: number[] };
  const canHold = humanTurn() && legal.holdable.length > 0 && !app.countdown;
  const t = theme();
  const label = v === 0 ? T("Die {n}, not rolled", { n: i + 1 })
    : `${T(held ? "Die {n}, showing {v}, held." : "Die {n}, showing {v}.", { n: i + 1, v })} ${canHold ? (held ? T("Activate to release") : T("Activate to hold")) : ""}`.trim();
  const res = ui.id(`die-${i}`).widget(label, {
    role: "toggle", checked: held, size: { width: size, height: size + 18 }, disabled: !canHold || v === 0,
    draw: (q, s) => {
      const k = s.scale;
      const lift = held && !s.reducedMotion ? -8 * k : 0;
      const x = q.x, y = q.y + 8 * k + lift, w = q.width, h = size * k;
      const alpha = s.disabled && !held ? 0.55 : 1;
      const face = alpha < 1 ? "#f4ead88c" : "#f4ead8";
      draw.box(x, y, w, h, { background: face, radius: 8.8, border: { width: held ? (s.highContrast ? 3.5 : 2) : 2, color: held ? t.select : "#ffffff1f" } });
      const ink = alpha < 1 ? "#33241a8c" : "#33241a";
      if (v === 0) { draw.text("–", x + w / 2, y + h / 2 - 12 * k, __l10nDrawOptions({ size: 24 * k, color: ink, align: "center", weight: "700" })); }
      else {
        // The ⚀–⚅ glyph: an outlined square with the pips.
        const g = h * 0.44, gx = x + (w - g) / 2, gy = y + h * 0.40 - g / 2;
        draw.box(gx, gy, g, g, { radius: (g * 0.12) / k, border: { width: 1.6, color: ink } }); // box lengths are logical px
        for (const [px, py] of PIPS[v]!) draw.circle(gx + g / 2 + px * g * 0.27, gy + g / 2 + py * g * 0.27, g * 0.085, ink);
        const valueSize = Math.max(9, size * 0.23) * k;
        draw.text(String(v), x + w - 4 * k, y + h - valueSize * 1.2,
          __l10nDrawOptions({ size: valueSize, color: ink, align: "end", weight: "700" }));
      }
      if (held) {
        const fs = 10 * k;
        draw.text(T("HELD"), x + w / 2, q.y + q.height - fs * 1.15, __l10nDrawOptions({ size: fs, color: t.select, align: "center", weight: "700", letterSpacing: 0.8 * k }));
      }
    },
  });
  if (res.focused) app.focusDie = i;
  if (res.activated && canHold && v > 0) tryHold(i);
}

// ------------------------------------------------------------------ the title
function titlePage(L: Layout): void {
  const f = frame();
  // Lodge key art behind the title card (a dim backdrop while it loads).
  ui.place("title-bg", { anchor: "top-start", x: -L.ox, y: -L.oy }, () => ui.widget("", {
    role: "none", size: { width: f.width / L.sc, height: f.height / L.sc },
    draw: (r) => {
      draw.box(r.x, r.y, r.width, r.height, {
        background: [
          { type: "linear", angle: 180, stops: [{ color: "#08050359", at: 0 }, { color: "#080503b3", at: 1 }] },
          { image: "assets/key-art.webp", size: "cover" }, "#140e0a",
        ],
      });
    },
  }));
  if (topModal() !== "title") return;
  const p = platform.progress();
  const hasSave = session.hasSnapshot();
  const daily = dailyDef();
  const doneToday = !!p.bestDaily[daily.id];
  const journeyDone = Object.values(p.journey).filter((j) => j.done).length;
  const w = Math.min(L.lw * 0.94, 640) - 41.6;
  const items: { id: string; label: string; sub: string; primary?: boolean; act: () => void }[] = [];
  if (hasSave) items.push({ id: "m-resume", label: T("Resume Table"), sub: T("continue your saved round"), primary: true, act: resumeSaved });
  items.push({ id: "m-practice", label: T("Practice"), sub: T("A full card. Pick how sharp the rival is."), primary: !hasSave, act: () => openModal("practice") });
  items.push({ id: "m-quick", label: T("Quick table"), sub: T("Six boxes against Bram, about two minutes."), act: startQuick });
  items.push({ id: "m-scorecards", label: T("Scorecards"), sub: T("new hands and optional Fever Time"), act: () => openModal("scorecards") });
  items.push({ id: "m-daily", label: T("Daily Table"), sub: doneToday ? T("{day} — played, best {best}", { day: daily.day!, best: p.bestDaily[daily.id]! }) : T("{day} — shared seed", { day: daily.day! }), act: () => startContent(dailyDef()) });
  items.push({ id: "m-journey", label: T("Journey"), sub: T("{n} / {total} stages cleared", { n: journeyDone, total: JOURNEY.length }), act: () => openModal("journey") });
  items.push({ id: "m-learn", label: T("Learn"), sub: T("interactive lessons, one rule at a time"), act: () => openModal("learn") });
  items.push({ id: "m-challenges", label: T("Challenges"), sub: T("constrained tables for sharp players"), act: () => openModal("challenges") });
  items.push({ id: "m-profile", label: T("Profile & Scores"), sub: T("achievements, leaderboards, stats"), act: () => { loadBoard(app.board?.key ?? "daily", app.board?.label ?? N("Daily tables")); openModal("profile"); } });
  if (!platform.signedIn()) items.push({ id: "m-signin", label: strings.t("starhermit.signIn"), sub: T("sync progress and settings to your account"), act: signIn });
  if (platform.inviteLink()) items.push({ id: "m-invite", label: strings.t("starhermit.invite"), sub: T("copy a link that adds you as friends"), act: copyInvite });
  items.push({ id: "m-help", label: T("Help & Rules"), sub: T("how a table works"), act: () => openModal("help") });
  items.push({ id: "m-settings", label: T("Settings"), sub: T("audio, display, language, graphics, controls"), act: () => openModal("settings") });
  items.push({ id: "m-online", label: T("Online tables"), sub: T("friends, saved turns, and ranked matches"), act: openLobby });
  items.push({ id: "m-quit", label: T("Quit"), sub: "", act: quit });
  const h = lastHeight.get("title") ?? 0;
  const avail = L.lh - 32;
  const body = (): void => {
    const r = ui.column("title-body", () => {
      para(T("A cozy mountain-lodge dice table. Roll five dice up to three times, hold the keepers, and fill your card — highest total wins."), w, "body", "tagline");
      ui.column("menu", () => { for (const it of items) menuButton(it.id, it.label, it.sub, w, it.primary, it.act); }, { width: w, spacing: 8.8, padding: { top: 6.4 } });
      para(T("Content v{v} · Rules v1 · seed-fair: every table is replayable and inspectable.", { v: CONTENT_VERSION }), w, "muted", "content-line");
    }, { width: w, spacing: 8 });
    lastHeight.set("title", r.height / L.sc + 35.2);
  };
  const fresh = frame().frame - app.modalOpened <= 4;
  // The title card is modal over the shell: a dialog without a dim of its own (the key art is the backdrop).
  ui.style(__l10nStyle("title-card")).dialog("Five Dice", "", true, () => {
    if (h > avail) ui.scrollArea("title-scroll", { width: w + 14, height: avail - 35.2 }, body, fresh ? { scrollTo: { top: 0 } } : undefined);
    else body();
  });
  const age = frame().frame - app.modalOpened;
  if (age >= 1 && age <= 3) ui.setFocus(items[0]!.id);
}
/** A menu-list button: the label at the start, its note at the end (under it when narrow). */
function menuButton(id: string, label: string, sub: string, w: number, primary: boolean | undefined, act: () => void, disabled = false): void {
  const inner = w - 35.2 - 2;
  const lw = textWidth(label, "strong"), sw = textWidth(sub, "sub");
  const one = lw + sw + 24 <= inner;
  const subCls = primary ? ["sub", "on-accent"] : ["sub"];
  const opts: ui.ButtonOptions = {
    content: () => {
      if (one) ui.row(`${id}-c`, () => { ui.style(__l10nStyle("strong"), __l10nStyle(primary ? { text: { color: "$on-accent" } } : {})).label(label); ui.spacer(); ui.style(...__l10nStyle(subCls.filter((c) => c === "sub")), __l10nStyle(primary ? { text: { color: "$on-accent" } } : {})).label(sub); }, { width: inner, align: "center" });
      else ui.column(`${id}-c`, () => { para(label, inner, "strong"); if (sub) ui.style(__l10nStyle("sub"), __l10nStyle(primary ? { text: { color: "$on-accent" } } : {})).paragraph(sub, inner); }, { width: inner, spacing: 2 });
    },
  };
  if (disabled) opts.disabled = true;
  if (ui.style(__l10nStyle(primary ? "menu-btn-primary" : "menu-btn"), __l10nStyle({ width: w })).id(id).button(label, opts)) act();
}

// ------------------------------------------------------------------ dialogs
/** A modal card: a scrolling body when taller than the window, a pinned footer (its buttons stay clickable). */
function dialogFrame(id: string, title: string, L: Layout, build: (w: number) => void, footer: ((w: number) => void) | null, onClose: (() => void) | null, focus: string | null = null, heading = true): void {
  const w = Math.min(640, L.lw * 0.94) - 41.6 - 2;
  const fh = footer ? (lastHeight.get(`dlg-${id}-foot`) ?? 56) + 12 : 0;
  const avail = Math.max(80, L.lh * 0.88 - 35.2 - fh);
  const h = lastHeight.get(`dlg-${id}`) ?? 0;
  const body = (): void => {
    const r = ui.column(`${id}-body`, () => {
      if (heading) ui.row(`${id}-title`, () => {
        const tw = w - (onClose ? 56 : 0);
        if (textWidth(title, "h2", "heading") <= tw) ui.style(__l10nStyle("h2")).id(`${id}-h`).heading(title);
        else ui.style(__l10nStyle("h2")).paragraph(title, tw);
        if (onClose) {
          ui.spacer();
          if (ui.style(__l10nStyle("btn")).id(`${id}-close`).button(T("Close"), { content: () => ui.label("✕") })) onClose();
        }
      }, { width: w, spacing: 8, align: "center" });
      build(w);
    }, { spacing: 8, width: w });
    lastHeight.set(`dlg-${id}`, r.height / L.sc);
  };
  const fresh = frame().frame - app.modalOpened <= 4;
  const open = ui.dialog(title, "", true, () => {
    if (h > avail) ui.scrollArea(`${id}-scroll`, { width: w + 14, height: avail }, body, fresh ? { scrollTo: { top: 0 } } : undefined);
    else body();
    if (footer) {
      const r = ui.column(`${id}-foot`, () => footer(w), { width: w, spacing: 8.8, padding: { top: 12 } });
      lastHeight.set(`dlg-${id}-foot`, r.height / L.sc - 12);
    }
  });
  const age = frame().frame - app.modalOpened;
  if (focus && age >= 1 && age <= 3) ui.setFocus(focus);
  // The Escape (or East) that opened it must not close it the same frame.
  if (!open && frame().frame !== app.modalOpened && onClose) onClose();
}
function dialogs(L: Layout): void {
  const m: Modal | null = topModal();
  switch (m) {
    case "practice": return practiceDialog(L);
    case "scorecards": return scorecardsDialog(L);
    case "online": return onlineDialog(L);
    case "learn": return learnDialog(L);
    case "journey": return journeyDialog(L);
    case "challenges": return challengesDialog(L);
    case "help": return helpDialog(L);
    case "settings": return settingsDialog(L);
    case "profile": return profileDialog(L);
    case "archive": return archiveDialog(L);
    case "archive-card": return archiveCardDialog(L);
    case "pause": return pauseDialog(L);
    case "results": return resultsDialog(L);
    case "confirm": return confirmDialog(L);
    default:
  }
}
function listDialog(id: string, title: string, L: Layout, build: (w: number) => void, focus: string): void {
  dialogFrame(id, title, L, build, null, closeModal, focus);
}
function practiceDialog(L: Layout): void {
  listDialog("practice", T("Practice setup"), L, (w) => {
    para(T("Unranked. Undo and hints are on; restart freely."), w, "muted");
    ui.column("practice-list", () => {
      Object.values(PRACTICE_DIFFICULTIES as Record<string, { id: string; name: string; blurb: string }>).forEach((d, i) => {
        menuButton(`practice-${i}`, T(d.name), T(d.blurb), w, false, () => startContent(practice({ difficulty: d.id })));
      });
      menuButton("practice-2p", T("Two players, one screen"), T("pass-and-play, no AI"), w, false, () => startContent(practice({ difficulty: "hearth", humans: 2, aiOpponents: 0 })));
    }, { width: w, spacing: 8.8 });
  }, "practice-0");
}
function scorecardsDialog(L: Layout): void {
  listDialog("scorecards", T("Scorecards"), L, (w) => {
    const card = getCard(app.scorecard)!;
    flow("scorecard-pick", CARDS.map((choice) => ({
      id: `scorecard-${choice.id}`, text: T(choice.name),
      style: [choice.id === app.scorecard ? "btn-primary" : "btn"],
      act: () => { app.scorecard = choice.id; },
    })), w, "start");
    para(T(card.description), w);
    if (card.id === "bingo") para(T("Scores above zero mark squares. Rows, columns and diagonals count."), w, "muted");
    ui.row("fever-option", () => {
      app.fever = ui.id("scorecard-fever").checkbox(T("Fever Time"), app.fever);
    }, { width: w });
    para(T("Rounds 4–6 give every seat one extra roll per turn."), w, "muted");
    const start = (humans: number, aiOpponents: number): void => {
      startContent(createScorecard({ card: card.id, fever: app.fever, difficulty: "hearth", humans, aiOpponents }));
    };
    menuButton("scorecard-solo", T("Solo"), T("Target {n}", { n: card.soloTarget }), w, false, () => start(1, 0));
    if (!card.solo) {
      menuButton("scorecard-ai", T("Play the lodge AI"), T("Hearth"), w, false, () => start(1, 1));
      menuButton("scorecard-local", T("Two players, one screen"), T("pass-and-play, no AI"), w, false, () => start(2, 0));
    }
  }, `scorecard-${app.scorecard}`);
}
let roomCode = "";
function onlineDialog(L: Layout): void {
  listDialog("online", T("Online tables"), L, (w) => {
    if (!platform.signedIn()) {
      para(T("Sign in to play online."), w);
      button({ id: "online-signin", text: strings.t("starhermit.signIn"), act: signIn });
      return;
    }
    const l = online.lobby;
    if (online.link.id) { para(T("Connecting to your table…"), w); return; }
    if (l.failed) para(T("The online request failed. Try again."), w, "muted");
    if (l.sent) para(T("Invitation sent."), w, "muted");
    for (const game of l.games) {
      const names = game.players.filter((p) => p.userId !== player()?.userId).map((p) => p.username).join(", ");
      menuButton(`online-session-${game.sessionId}`, names, game.myTurn ? T("Your turn") : T("Waiting for the other player"),
        w, game.myTurn, () => openOnlineTable(game.sessionId), l.busy);
    }
    const room = l.room;
    if (room) {
      const contest = online.roomContest(room);
      const min = contest ? 4 : 2;
      para(T(contest ? contest === "championship" ? "Championship" : "Survivor blitz" : "Friends table"), w, "h3");
      if (room.joinCode) menuButton("online-code-copy", T("Copy room code"), room.joinCode, w, false,
        () => { clipboard.writeText(room.joinCode!); toast(T("Room code copied.")); });
      para(room.participants.map((p) => p.displayName || p.username).join(" · "), w);
      if (room.hostUserId === player()?.userId)
        menuButton("online-start", T("Start table"), T("{min}–{max} players", { min, max: room.seatsPerTeam }),
          w, true, online.startRoom, room.participants.length < min || l.busy);
      menuButton("online-leave", T("Leave room"), "", w, false, online.leaveRoom, l.busy);
    } else {
      menuButton("online-create", T("Friends table"), T("Create a room for 2–4 players"), w, false, online.createRoom, l.busy || l.searching);
      roomCode = ui.textField("online-code", roomCode, { width: w, maxChars: 32, placeholder: T("Room code") });
      menuButton("online-join", T("Join room"), "", w, false, () => online.joinRoom(roomCode), l.busy || l.searching || !roomCode.trim());
      menuButton("online-championship", T("Championship"), T("Play a full card. The top half advance to the final."),
        w, false, () => online.enterContest("championship"), l.busy || l.searching);
      menuButton("online-survivor", T("Survivor blitz"), T("90-second cards. The lowest scores drop out each stage."),
        w, false, () => online.enterContest("survivor"), l.busy || l.searching);
    }
    const rank = l.elo == null ? "" : T("{rank} · {n} rating", {
      rank: T(l.elo < 1200 ? "Ember" : l.elo < 1400 ? "Hearth" : "Summit"), n: l.elo,
    });
    menuButton("online-ranked", l.searching ? T("Cancel search") : T("Ranked table"), rank, w, false,
      online.rankSearch, l.busy || !!room);
    para(T("Play and wait"), w, "h3");
    para(T("Invite a friend and take turns when each of you returns."), w);
    for (const invitation of l.invites) {
      const name = l.contacts.find((entry) => entry.userId === invitation.from)?.username ?? T("Player");
      ui.row(`online-invitation-${invitation.inviteId}`, () => {
        para(name, Math.max(68, w * 0.25));
        button({ id: `online-accept-${invitation.inviteId}`, text: T("Accept"), act: () => online.acceptAsync(invitation.inviteId), disabled: l.busy });
        button({ id: `online-decline-${invitation.inviteId}`, text: T("Decline"), act: () => online.declineAsync(invitation.inviteId), disabled: l.busy });
      }, { width: w, spacing: 6 });
    }
    for (const friend of l.contacts)
      menuButton(`online-friend-${friend.userId}`, friend.username, T("Invite"), w, false, () => online.inviteAsync(friend.userId), l.busy);
    if (l.weekly) {
      para(T("Weekly dice league"), w, "h3");
      if (l.reset != null) para(T("Resets {day} (UTC)", { day: new Date(l.reset).toISOString().slice(0, 10) }), w, "muted");
      if (!l.weekly.length) para(T("No entries yet — play a table!"), w, "muted");
      for (const entry of l.weekly)
        para(`${entry.rank}. ${entry.displayName || entry.username} · ${T("{n} points", { n: entry.score })}`, w);
    }
  }, "online-close");
}
function learnDialog(L: Layout): void {
  listDialog("learn", T("Learn"), L, (w) => {
    ui.column("learn-list", () => {
      (LESSONS as Def[]).forEach((l, i) => {
        const done = options.tutorialsDone[l.id];
        menuButton(`lesson-${i}`, `${i + 1}. ${T(l.name)}${done ? " ✓" : ""}`, "", w, false, () => startContent(l));
      });
    }, { width: w, spacing: 8.8 });
  }, "lesson-0");
}
function journeyDialog(L: Layout): void {
  const progress = platform.progress().journey;
  let unlocked = 0;
  while (unlocked < JOURNEY.length && progress[(JOURNEY[unlocked] as Def).id]?.done) unlocked++;
  listDialog("journey", T("Journey"), L, (w) => {
    const gap = 9.6;
    const cols = Math.max(1, Math.floor((w + gap) / (150 + gap)));
    const cw = (w - gap * (cols - 1)) / cols;
    (TRAILS as { name: string }[]).forEach((trail, t) => {
      ui.column(`trail-${t}-h`, () => ui.style(__l10nStyle("h3")).label(T(trail.name)), { padding: { top: 6.4 } });
      ui.column(`trail-${t}`, () => {
        for (let r = 0; r < 8; r += cols) {
          ui.row(`trail-${t}-r${r}`, () => {
            for (let s = r; s < Math.min(8, r + cols); s++) {
              const idx = t * 8 + s;
              const stage = JOURNEY[idx] as Def & { goal?: { type: string; target?: number } };
              const rec = progress[stage.id];
              const locked = idx > unlocked;
              const name = defTitle(stage);
              const inner = cw - 24.4;
              if (ui.style(__l10nStyle(stage.mastery ? "stage-card-mastery" : "stage-card"), __l10nStyle({ width: cw })).id(`stage-${idx}`).button(locked ? T("{name} (locked)", { name }) : name, {
                disabled: locked,
                content: () => ui.column(`stage-${idx}-c`, () => {
                  ui.style(__l10nStyle("body")).label(`${stage.stage}. ${stage.mastery ? T("Mastery") : ""}`);
                  ui.style(__l10nStyle("stars")).label(rec?.done ? "★".repeat(rec.stars || 1) : locked ? "🔒" : "—");
                  para(stage.goal?.type === "score" ? T("Target {n}", { n: stage.goal.target! }) : T("{n}-handed", { n: stage.players.length }), inner, "muted");
                }, { width: inner, spacing: 2, align: "start" }),
              })) startContent(stage);
            }
          }, { spacing: gap, align: "stretch" });
        }
      }, { width: w, spacing: gap });
    });
  }, `stage-${Math.min(unlocked, JOURNEY.length - 1)}`);
}
function challengesDialog(L: Layout): void {
  listDialog("challenges", T("Challenges"), L, (w) => {
    ui.column("ch-list", () => {
      (CHALLENGES as Def[]).forEach((ch, i) => {
        const rec = platform.progress().challenges[ch.id];
        menuButton(`challenge-${i}`, `${T(ch.name)}${rec?.done ? " ✓" : ""}`, T(ch.blurb ?? ""), w, false, () => startContent(ch));
      });
    }, { width: w, spacing: 8.8 });
  }, "challenge-0");
}
function helpDialog(L: Layout): void {
  listDialog("help", T("Help & Rules"), L, (w) => {
    const st = app.hud ? session.state : null;
    const card = getCard(st?.card)!;
    const categories = st ? enabledCategories(st) : CATEGORIES;
    ui.style(__l10nStyle("h3")).label(T("How a table works"));
    para(card.id === "maxi" ? T(card.description)
      : T("Roll five dice. You may reroll any unheld dice twice more (three rolls total). Tap a die to hold it between rolls. Then choose exactly one open category on the card to score. When every category on every card is filled, the highest grand total wins."), w);
    if (st?.feverRounds) para(T("Rounds 4–6 give every seat one extra roll per turn."), w);
    if (card.id === "bingo") para(T("Scores above zero mark squares. Rows, columns and diagonals count."), w);
    ui.style(__l10nStyle("h3")).label(T("The card"));
    ui.column("help-cats", () => {
      for (const cat of categories) para(`• ${T(cat.name)} — ${T(cat.desc)}`, w);
    }, { width: w, spacing: 2 });
    const upper = categories.filter((cat) => cat.section === "upper");
    if (card.bonus > 0 && upper.length) para(T("Upper rows ({first}…{last}) totaling {n}+ earn a {bonus}-point lodge bonus.", {
      first: T(upper[0]!.name), last: T(upper[upper.length - 1]!.name), n: card.bonusAt, bonus: card.bonus,
    }), w);
    ui.style(__l10nStyle("h3")).label(T("Controls"));
    para(T("Roll: {roll} or the Roll button. Hold die: {hold} or tap. Hint: {hint}. Undo: {undo} where allowed. Pause: {pause}. Camera: {camera}. {prev}/{next} move focus; {confirm} confirms. Gamepad: D-pad moves focus, A holds, X rolls, Start pauses.", {
      roll: keyName("roll"), hold: Array.from({ length: (app.hud && session.state?.dice.length) || 5 }, (_, i) => keyName(`hold${i}`)).join(", "), hint: keyName("hint"), undo: keyName("undo"),
      pause: keyName("pause"), camera: keyName("camera"), prev: keyName("focus_prev"), next: keyName("focus_next"), confirm: keyName("confirm"),
    }), w);
    para(T("Every table is seeded and replayable; the same seed and choices always produce the same dice."), w, "muted");
  }, "help-close");
}
function settingsDialog(L: Layout): void {
  listDialog("settings", T("Settings"), L, (w) => {
    const row = (id: string, label: string, control: (cw: number) => void): void => {
      ui.row(`${id}-row`, () => {
        para(label, Math.max(80, w * 0.45), "body");
        ui.spacer();
        control(Math.min(240, w * 0.5));
      }, { width: w, align: "center", spacing: 12, height: 48 });
    };
    const select = (id: string, label: string, cur: number, items: string[], set: (i: number) => void): void => {
      row(id, label, (cw) => { const next = ui.style(__l10nStyle({ width: cw })).id(id).select(label, cur, items); if (next !== cur) set(next); });
    };
    const toggle = (key: "captions" | "leftHanded" | "holdToConfirm" | "timingAssist" | "haptics", label: string): void => {
      const cur = options[key];
      const next = ui.id(`set-${key}`).checkbox(label, cur);
      if (next !== cur) platform.setOption(key, next);
    };
    ui.style(__l10nStyle("h3")).label(T("Audio"));
    para(T("Volumes, mute, graphics quality, frame rate, language, reduced motion, high contrast and text size are in the StarHermit Options."), w, "muted");
    flow("set-runtime", [{ id: "btn-options", text: T("Open Options"), act: () => __l10nOptions() }], w, "start");
    toggle("captions", T("Captions for audio cues"));
    ui.style(__l10nStyle("h3")).label(T("Display"));
    const ti = Math.max(0, (THEMES as { id: string }[]).findIndex((x) => x.id === options.theme));
    select("set-theme", T("Theme"), ti, (THEMES as { name: string }[]).map((x) => T(x.name)), (i) => platform.setOption("theme", (THEMES[i] as { id: string }).id));
    const CAM: [string, string][] = [["standard", N("Standard")], ["low", N("Low")], ["overhead", N("Overhead")]];
    const ci = Math.max(0, CAM.findIndex(([v]) => v === options.cameraTilt));
    select("set-camera", T("Camera"), ci, CAM.map(([, n]) => T(n)), (i) => platform.setOption("cameraTilt", CAM[i]![0]));
    const PAL: [string, string][] = [["default", N("Default")], ["deuteranopia", N("Deuteranopia-safe")], ["protanopia", N("Protanopia-safe")], ["tritanopia", N("Tritanopia-safe")]];
    const pi = Math.max(0, PAL.findIndex(([v]) => v === options.palette));
    select("set-palette", T("Color-vision palette"), pi, PAL.map(([, n]) => T(n)), (i) => platform.setOption("palette", PAL[i]![0]));
    ui.style(__l10nStyle("h3")).label(T("Controls & access"));
    toggle("leftHanded", T("Left-handed controls"));
    toggle("holdToConfirm", T("Hold to confirm scoring"));
    toggle("timingAssist", T("Timing assistance"));
    toggle("haptics", T("Haptics"));
    flow("set-buttons", [
      { id: "btn-rebind", text: T("Change keys and buttons"), act: () => requestRebind() },
      { id: "btn-tutorials", text: T("Replay tutorials"), act: () => { platform.setOption("tutorialsDone", {}); toast(T("Tutorials reset")); } },
    ], w, "start");
  }, "btn-options");
}
function profileDialog(L: Layout): void {
  const p = platform.progress();
  listDialog("profile", T("Profile & Scores"), L, (w) => {
    menuButton("btn-archive", T("Game Archive"), "", w, false, () => openModal("archive"));
    if (platform.signedIn()) {
      ui.row("prof-player", () => { para(T("Player"), w * 0.4); ui.spacer(); ui.style(__l10nStyle("strong")).label(platform.displayName() || "…"); }, { width: w, align: "center", height: 44 });
    } else {
      ui.row("prof-name", () => {
        para(T("Display name"), w * 0.4);
        ui.spacer();
        const cur = app.guestName === "Guest" ? playerName("Guest") : app.guestName;
        const next = ui.style(__l10nStyle("name-field")).textField("name-field", cur, { maxChars: 20, width: Math.min(240, w * 0.55) });
        if (next !== cur) setGuestName(next);
      }, { width: w, align: "center", spacing: 12 });
    }
    para(platform.signedIn() ? T("Signed in with your account.") : T("Guest profile — progress is stored on this device. Sign in from the host shell for durable cloud progress."), w, "muted");
    para(syncLabel(), w, "muted");
    ui.style(__l10nStyle("h3")).label(T("Lifetime"));
    const t = p.totals;
    para(T("{games} tables · {wins} wins · {points} total points · {avalanches} avalanches · {days} active days", { games: t.games, wins: t.wins, points: t.points, avalanches: t.avalanches, days: p.streakDays.length }), w);
    ui.style(__l10nStyle("h3")).label(T("Achievements"));
    ui.column("ach-list", () => {
      for (const a of ACHIEVEMENTS as { key: string; name: string; desc: string }[]) {
        const got = !!p.achievements[a.key];
        ui.column(`ach-${a.key}`, () => { para(`${got ? "🏆" : "○"} ${T(a.name)}`, w - 22, "ach-name"); para(T(a.desc), w - 22, "muted"); }, { style: got ? "ach" : "ach-locked", width: w, spacing: 2 });
      }
    }, { width: w, spacing: 6.4 });
    ui.style(__l10nStyle("h3")).label(T("Leaderboards"));
    flow("board-tabs", [
      { id: "tab-daily", text: T("Daily"), act: () => loadBoard("daily", N("Daily tables")) },
      { id: "tab-challenge", text: T("Challenge"), act: () => loadBoard("challenge", N("Challenge tables")) },
      { id: "tab-journey", text: T("Journey wins"), act: () => loadBoard("journey", N("Journey wins")) },
    ], w, "start");
    const b = app.board;
    if (!b || !b.entries) { para(T("Loading…"), w, "muted"); return; }
    para(`${T(b.label)} · ${T(b.source)}`, w, "muted", "board-label");
    const cw = [36, w - 36 - 90, 90];
    ui.row("lb-head", () => { cell("lb-h0", "#", cw[0]!, "th"); cell("lb-h1", T("Player"), cw[1]!, "th"); cell("lb-h2", T("Score"), cw[2]!, "th", true); }, { style: "table-row", width: w, spacing: 0, padding: { top: 4.8, bottom: 4.8 } });
    if (!b.entries.length) para(T("No entries yet — play a table!"), w);
    b.entries.slice(0, 10).forEach((e, i) => {
      const cls = e.me ? "cell-me" : "cell";
      ui.row(`lb-${i}`, () => { cell(`lb-${i}-0`, String(i + 1), cw[0]!, cls); cell(`lb-${i}-1`, playerName(e.name), cw[1]!, cls); cell(`lb-${i}-2`, String(e.score), cw[2]!, cls, true); }, { style: "table-row", width: w, spacing: 0, padding: { top: 4.8, bottom: 4.8 } });
    });
  }, "profile-close");
}
function archiveTitle(record: ArchivedResult): string {
  const def = findContent(record.contentId) as Def | null;
  if (def) return defTitle(def);
  if (record.mode === "daily") return T("Daily Table — {day}", { day: record.contentId.slice(6) });
  if (record.mode === "scorecard") {
    const card = getCard(record.contentId.split("-")[1]);
    return card ? T(card.name) : T("Scorecards");
  }
  if (record.mode === "practice") {
    const difficulty = record.contentId.split("-")[1] ?? "";
    const preset = (PRACTICE_DIFFICULTIES as Record<string, { name: string }>)[difficulty];
    if (preset) return T("Practice — {name}", { name: T(preset.name) });
  }
  return T("Results");
}
function archiveDialog(L: Layout): void {
  listDialog("archive", T("Game Archive"), L, (w) => {
    if (!results.length) para(T("No entries yet — play a table!"), w);
    results.slice().reverse().forEach((record, i) => {
      const date = new Date(record.at ?? NaN);
      const info = [T("{n} points", { n: record.score.grand })];
      if (Number.isFinite(date.getTime())) info.unshift(date.toISOString().slice(0, 10));
      if (record.reason === "gave-up") info.push(T("Table forfeited"));
      menuButton(`archive-${i}`, archiveTitle(record), info.join(" · "), w, false, () => {
        app.archived = record;
        app.archiveSeat = 0;
        openModal("archive-card");
      });
    });
  }, results.length ? "archive-0" : "archive-close");
}
function archiveCardDialog(L: Layout): void {
  const record = app.archived;
  if (!record) return;
  listDialog("archive-card", archiveTitle(record), L, (w) => {
    if (record.rankings.length > 1) flow("archive-seats", record.rankings.map((seat) => ({
      id: `archive-seat-${seat.player}`,
      text: playerName(seat.name),
      style: seat.player === app.archiveSeat ? ["btn-primary"] : undefined,
      act: () => { app.archiveSeat = seat.player; },
    })), w, "start");
    const totals = record.rankings.find((seat) => seat.player === app.archiveSeat) ?? record.score;
    para(T("{n} points", { n: totals.grand }), w, "strong", "archive-grand");
    para(T("Upper {upper} · Bonus {bonus} · Lower {lower}", totals), w, "muted");
    const card = record.cards?.[app.archiveSeat];
    if (!card) { para(T("Only totals were saved for this table."), w, "muted"); return; }
    for (const { id, name } of ALL_CATEGORIES as { id: string; name: string }[]) {
      if (!(id in card)) continue;
      ui.row(`archive-box-${id}`, () => {
        para(T(name), w - 64);
        ui.spacer();
        cell(`archive-value-${id}`, String(card[id] ?? "—"), 56, "cell", true);
      }, { style: "table-row", width: w, spacing: 0 });
    }
  }, "archive-card-close");
}
function pauseDialog(L: Layout): void {
  dialogFrame("pause", T(online.link.id ? "Table" : "Paused"), L, (w) => {
    ui.column("pause-list", () => {
      menuButton("btn-resume-table", T("Resume"), "", w, true, resumeTable);
      menuButton("btn-pause-settings", T("Settings"), "", w, false, () => openModal("settings"));
      menuButton("btn-pause-help", T("Help"), "", w, false, () => openModal("help"));
      if (online.link.id) menuButton("online-back-lobby", T("Back to online tables"), "", w, false, openLobby);
      menuButton("btn-pause-leave", T("Leave table"), "", w, false, () => app.confirm == null && confirmForfeit());
    }, { width: w, spacing: 8.8 });
  }, null, resumeTable, "btn-resume-table");
}
function confirmForfeit(): void {
  app.confirm = { text: () => T("Forfeit this table?"), yes: giveUp };
  openModal("confirm");
}
function confirmDialog(L: Layout): void {
  const c = app.confirm;
  if (!c) { closeModal(); return; }
  dialogFrame("confirm", T("Confirm"), L, (w) => {
    para(c.text(), w);
    ui.row("confirm-row", () => {
      button({ id: "btn-yes", text: T("Yes"), style: ["btn-danger"], act: () => { closeModal(); c.yes(); } });
      button({ id: "btn-cancel", text: T("Cancel"), act: closeModal });
    }, { spacing: 8 });
  }, null, closeModal, "btn-yes");
}
function resultsDialog(L: Layout): void {
  const x = app.results;
  if (!x) { showTitle(); return; }
  const { record, won, newly } = x;
  const b = record.score;
  const headline = won ? T("You take the table!") : record.reason === "gave-up" ? T("Table forfeited") : record.reason === "time-limit" ? T("The blizzard wins") : T("The lodge keeps its crown");
  dialogFrame("results", T("Results"), L, (w) => {
    if (!L.short) art("results-art", won ? "assets/results-win.webp" : "assets/results-lose.webp", w, Math.min(w * 0.3, 176, L.lh * 0.22), 9.6);
    para(headline, w, "h2", "results-h");
    const secs = (record.durationMs / 1000).toFixed(0);
    para(T(record.invalid === 1
      ? "Your card: upper {upper} + bonus {bonus} + lower {lower} = {grand} points · {invalid} invalid action · {secs}s"
      : "Your card: upper {upper} + bonus {bonus} + lower {lower} = {grand} points · {invalid} invalid actions · {secs}s",
    { upper: b.upper, bonus: b.bonus, lower: b.lower, grand: b.grand, invalid: record.invalid, secs }), w, "body", "results-line");
    const par = session.def?.par?.score;
    if (par) para(T("Par for this table: {n}", { n: par }), w, "muted");
    const narrow = w < 420;
    const splits = narrow ? [] : [{ key: "upper", label: T("Upper") }, { key: "bonus", label: T("Bonus") }, { key: "lower", label: T("Lower") }] as const;
    const scoreColumns = [...splits, { key: "grand", label: T("Total") } as const];
    const rankWidth = 30;
    const num = Math.min((w - rankWidth - 82) / scoreColumns.length,
      Math.max(64, ...scoreColumns.map(({ label }) => textWidth(label, "th") + 12)));
    const nameWidth = w - rankWidth - num * scoreColumns.length;
    const rowStyle = { style: "table-row", width: w, spacing: 0, padding: { top: 4.8, bottom: 4.8 } };
    const cls = (me: boolean): string => (me ? "cell-me" : "cell");
    ui.column("rank-table", () => {
      ui.row("rank-head", () => {
        cell("rh0", "#", rankWidth, "th"); cell("rh1", T("Player"), nameWidth, "th");
        scoreColumns.forEach(({ key, label }) => cell(`rh-${key}`, label, num, "th", true));
      }, rowStyle);
      record.rankings.forEach((r, i) => {
        ui.row(`rank-${i}`, () => {
          const style = cls(r.player === (record.seat ?? 0));
          cell(`r${i}-0`, String(i + 1), rankWidth, style);
          cell(`r${i}-1`, playerName(r.name), nameWidth, style);
          scoreColumns.forEach(({ key }) => cell(`r${i}-${key}`, String(r[key]), num, style, true));
        }, rowStyle);
      });
    }, { width: w, spacing: 0 });
    const lb = leaderboardLine();
    if (lb) para(lb, w, "muted", "results-lb");
    if (newly.length) {
      ui.style(__l10nStyle("h3")).label(T("Achievements unlocked"));
      for (const key of newly) {
        const a = ACHIEVEMENTS.find((q: { key: string }) => q.key === key) as { name: string; desc: string } | undefined;
        if (a) ui.column(`new-${key}`, () => { para(`🏆 ${T(a.name)}`, w - 22, "ach-name"); para(T(a.desc), w - 22, "muted"); }, { style: "ach", width: w, spacing: 2 });
      }
    }
  }, (w) => {
    const next = nextStage();
    const list: { id: string; text: string; primary: boolean; act: () => void }[] = [];
    if (next) list.push({ id: "btn-next", text: T("Next: {name}", { name: defTitle(next) }), primary: true, act: () => startContent(next) });
    list.push(record.mode === "online"
      ? { id: "btn-again", text: T("Back to online tables"), primary: true, act: openLobby }
      : { id: "btn-again", text: T("Play again"), primary: !next, act: playAgain });
    list.push({ id: "btn-title", text: T("Back to title"), primary: false, act: showTitle });
    for (const b2 of list) menuButton(b2.id, b2.text, "", w, b2.primary, b2.act);
  }, null, next0(), false);
}
const next0 = (): string => (nextStage() ? "btn-next" : "btn-again");

// ------------------------------------------------------------------ captions
function soundCaption(stage: Rect): void {
  const c = app.caption;
  if (c) {
    ui.place("caption", { anchor: "top-start", x: stage.x + 9.6, y: stage.y + stage.h - 40 }, () => ui.row("caption-row", () => {
      ui.style(__l10nStyle("caption")).id("caption").label(`♪ ${c.text}`);
    }, { style: "caption-box", align: "center" }));
  }
}

export function drawScreens(): void {
  if (!(topModal() === "help")) { drawScreensImmediate(); return; }
  const actions = ["hold0","hold1","hold2","hold3","hold4","hold5","roll","hint","undo","pause","camera","focus_prev","focus_next","confirm"];
  const currentCard = app.hud && session.state ? [session.state.card, session.state.disabledCategories] : null;
  const version = JSON.stringify([(app as any).settings ?? (app as any).options ?? {}, (platform as any).options ?? {}, actions.map((action) => bindings(action)), currentCard]);
  ui.retain!("help-screen", version, drawScreensImmediate);
}
