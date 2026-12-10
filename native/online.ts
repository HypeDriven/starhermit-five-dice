// Lobby operations use StarHermit rosters, matchmaking, and durable session IDs.
import { connectGame, friends, gameInfo, leaderboards, matchmaking, player, rooms, sessions,
  type Friend, type GameSocket, type LeaderboardEntry, type Room, type RoomSocket, type Session, type SessionInvite } from "starhermit:platform";
import { type ResultRecord, type State } from "./main.ts";

export interface TableView {
  ids: string[];
  table: State & { nextCmdId: number };
  mode: "friends" | "async" | "ranked" | ContestMode;
  deadline: number | null;
  revision: number;
  winner: number | null;
  rankings: ResultRecord["rankings"] | null;
  contest?: { stage: number; stages: number; standing: number; remaining: number; eliminated: number | null;
    finished: boolean; standings: { player: number; name: string; grand: number; eliminated: number | null; finished: boolean }[] };
  events: ({ type: string } & Record<string, unknown>)[];
}
type ContestMode = "championship" | "survivor";

export const lobby = {
  room: null as Room | null, contacts: [] as Friend[], games: [] as Session[], invites: [] as SessionInvite[],
  searching: false, busy: false, failed: false, sent: false,
  elo: null as number | null, weekly: null as LeaderboardEntry[] | null, reset: null as number | null,
};
export const link = {
  id: null as string | null, view: null as TableView | null, seat: -1, ready: false, waiting: false,
};

let liveRoom: RoomSocket | null = null;
let match: GameSocket | null = null;
let poll: ReturnType<typeof setTimeout> | null = null;
let pending: ReturnType<typeof setTimeout> | null = null;
let openTable: ((id: string) => void) | null = null;
let epoch = 0;

export function leaveLobby(): void {
  epoch++;
  openTable = null;
  if (poll != null) clearTimeout(poll);
  poll = null;
  liveRoom?.close();
  liveRoom = null;
  lobby.room = null;
  lobby.contacts = [];
  lobby.games = [];
  lobby.invites = [];
  lobby.weekly = null;
  lobby.reset = lobby.elo = null;
  lobby.busy = lobby.failed = lobby.sent = lobby.searching = false;
}

export function enterLobby(open: (id: string) => void): void {
  leaveLobby();
  openTable = open;
  if (!player()) return;
  const token = epoch;
  void gameInfo().then(({ me }) => {
    if (epoch === token) lobby.elo = me?.elo ?? 1200;
  }).catch(() => {});
  void leaderboards.list().then(async (list) => {
    const board = list.find((entry) => entry.key === "weekly-dice");
    if (!board) return;
    const results = await leaderboards.entries(board.id, { pageSize: 10 });
    if (epoch === token) {
      lobby.reset = board.nextResetAt;
      lobby.weekly = results.items;
    }
  }).catch(() => {});
  void friends.list().then((list) => {
    if (epoch === token) lobby.contacts = list;
  }).catch(() => {});
  void rooms.mine().then((room) => {
    if (epoch === token && room && !lobby.room && !lobby.busy) {
      if (room.status !== "playing" && room.status !== "closed") watchRoom(room);
    }
  }).catch(() => {});
  void refresh(token);
}

async function refresh(token: number): Promise<void> {
  const [saved, invitations, ticket] = await Promise.allSettled([sessions.list(), sessions.invites(), matchmaking.ticket()]);
  if (epoch !== token) return;
  if (saved.status === "fulfilled") lobby.games = saved.value.filter((game) => game.status === "active" && game.players.length > 1);
  if (invitations.status === "fulfilled") lobby.invites = invitations.value.incoming.filter((invite) => invite.status.toLowerCase() === "pending");
  if (ticket.status === "fulfilled" && !lobby.busy) {
    const entry = ticket.value;
    if (lobby.searching && entry?.status === "matched" && entry.sessionId) { openTable?.(entry.sessionId); return; }
    lobby.searching = entry?.status === "queued";
  }
  poll = setTimeout(() => { void refresh(token); }, 2200);
}

function watchRoom(room: Room): void {
  lobby.room = room;
  if (room.gameSessionId) { openTable?.(room.gameSessionId); return; }
  liveRoom?.close();
  const client = rooms.connect(room.id);
  liveRoom = client;
  client.on("roster", (roster) => {
    if (liveRoom !== client) return;
    lobby.room = roster;
    if (roster.gameSessionId) openTable?.(roster.gameSessionId);
  });
  client.on("stopped", () => {
    if (liveRoom === client) { lobby.room = null; liveRoom = null; }
  });
}

async function lobbyAction(action: (token: number) => Promise<void>): Promise<void> {
  if (!openTable || lobby.busy) return;
  const token = epoch;
  lobby.busy = true;
  lobby.failed = lobby.sent = false;
  try { await action(token); }
  catch { if (epoch === token) lobby.failed = true; }
  finally { if (epoch === token) lobby.busy = false; }
}

export function createRoom(): void {
  void lobbyAction(async (token) => {
    const room = await rooms.create({ teamCount: 1, seatsPerTeam: 4, isVisible: false, joinInProgress: false, backfillAiPlayers: false });
    if (epoch === token) watchRoom(room);
  });
}
export function enterContest(mode: ContestMode): void {
  void lobbyAction(async (token) => {
    const metadata = { fiveDice: mode };
    const seatsPerTeam = mode === "championship" ? 8 : 16;
    const joined = await rooms.quickJoin({ teamCount: 1, seatsPerTeam, metadata });
    if (epoch !== token) return;
    if (joined) { watchRoom(joined); return; }
    const room = await rooms.create({ teamCount: 1, seatsPerTeam, metadata, isVisible: true, backfillAiPlayers: false });
    if (epoch !== token) return;
    const opened = await rooms.open(room.id);
    if (epoch === token) watchRoom(opened);
  });
}
export function roomContest(room: Room): ContestMode | null {
  const m = room.metadata;
  if (!m || typeof m !== "object" || Array.isArray(m)) return null;
  return m.fiveDice === "championship" || m.fiveDice === "survivor" ? m.fiveDice : null;
}
export function joinRoom(code: string): void {
  void lobbyAction(async (token) => {
    const room = await rooms.joinByCode(code.trim());
    if (epoch === token) watchRoom(room);
  });
}
export function startRoom(): void {
  const id = lobby.room?.id;
  if (!id) return;
  void lobbyAction(async (token) => {
    const room = await rooms.start(id);
    if (epoch === token) watchRoom(room);
  });
}
export function leaveRoom(): void {
  const id = lobby.room?.id;
  if (!id) return;
  void lobbyAction(async (token) => {
    await rooms.leave(id);
    if (epoch === token) {
      lobby.room = null;
      liveRoom?.close();
      liveRoom = null;
    }
  });
}

export function rankSearch(): void {
  void lobbyAction(async (token) => {
    if (lobby.searching) {
      await matchmaking.cancel();
      if (epoch === token) lobby.searching = false;
      return;
    }
    const result = await matchmaking.enqueue(["duel"]);
    if (epoch !== token) return;
    if (result.status === "matched" && result.sessionId) openTable?.(result.sessionId);
    else lobby.searching = result.status === "queued";
  });
}
export function inviteAsync(userId: string): void {
  void lobbyAction(async (token) => {
    await sessions.invite(userId);
    if (epoch === token) lobby.sent = true;
  });
}
export function acceptAsync(id: string): void {
  void lobbyAction(async (token) => {
    const sessionId = await sessions.acceptInvite(id);
    if (epoch === token) openTable?.(sessionId);
  });
}
export function declineAsync(id: string): void {
  void lobbyAction(async (token) => {
    await sessions.declineInvite(id);
    if (epoch === token) lobby.invites = lobby.invites.filter((entry) => entry.inviteId !== id);
  });
}

function clearPending(): void {
  if (pending != null) clearTimeout(pending);
  pending = null;
  link.waiting = false;
}
export function disconnect(): void {
  const client = match;
  match = null;
  client?.close();
  clearPending();
  link.id = null;
  link.view = null;
  link.seat = -1;
  link.ready = false;
}
export function connect(id: string, receive: (view: TableView, first: boolean) => void, fail: (closed: boolean) => void): void {
  disconnect();
  link.id = id;
  const client = connectGame(id);
  match = client;
  const stop = (): void => {
    if (match !== client || (link.view?.contest?.finished ?? link.view?.table.status === "finished")) return;
    clearPending();
    link.ready = false;
    fail(true);
  };
  client.on("open", () => { if (match === client) client.sendCommand({ type: "sync" }); });
  client.on("disconnected", () => {
    if (match === client) { clearPending(); link.ready = false; }
  });
  client.on("error", () => {
    if (match === client) {
      const waiting = link.waiting;
      clearPending();
      if (waiting) client.sendCommand({ type: "sync" });
      fail(false);
    }
  });
  client.on("stopped", stop);
  client.on("abandoned", stop);
  client.on("game", (packet) => {
    if (match !== client || !packet || typeof packet !== "object" || Array.isArray(packet) || packet.type !== "dice-table") return;
    const view = packet as unknown as TableView;
    const account = player()?.userId;
    if (!account || !Array.isArray(view.ids) || !view.table?.players) return;
    const seat = view.ids.indexOf(account);
    if (seat < 0 || (link.view?.revision ?? 0) > view.revision) return;
    const first = !link.view;
    const previous = link.view;
    if (first || previous?.table.nextCmdId !== view.table.nextCmdId ||
      previous?.contest?.stage !== view.contest?.stage || previous?.table.status !== view.table.status) clearPending();
    link.ready = true;
    link.seat = seat;
    link.view = view;
    receive(view, first);
  });
}

export function canAct(): boolean {
  return link.ready && !link.waiting && link.view?.table.status === "active" && link.view.table.current === link.seat;
}

export function command(type: "roll" | "hold" | "score" | "resign", data: { index?: number; category?: string } = {}): boolean {
  const client = match;
  const table = link.view?.table;
  if (!client || !table || !link.ready || link.waiting || table.status !== "active") return false;
  if (type !== "resign" && !canAct()) return false;
  const stage = link.view?.contest?.stage;
  if (!client.sendCommand({ type, id: table.nextCmdId, ...(stage === undefined ? {} : { stage }), ...data })) return false;
  link.waiting = true;
  pending = setTimeout(() => {
    clearPending();
    if (match === client) client.sendCommand({ type: "sync" });
  }, 2400);
  return true;
}
