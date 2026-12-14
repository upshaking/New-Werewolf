const assert = require('node:assert/strict');
const { once } = require('node:events');
const test = require('node:test');
const { startGame, getGameView, actGame, tickGame } = require('../game.js');
const { createAppServer } = require('../server.js');

function makeGame(sheriff = false) {
  const players = Array.from({ length: 13 }, (_, index) => ({
    id: `p${index + 1}`,
    name: `玩家${index + 1}`,
    seat: index + 1,
  }));
  const room = {
    players,
    hostId: players[0].id,
    settings: { sheriff, turnSeconds: 30, speechSeconds: 60 },
    game: null,
  };
  let now = 1_000_000;
  startGame(room, now);
  const view = (id) => getGameView(room, id);
  const ids = (role) => players.map(({ id }) => id).filter((id) => view(id).me.roleId === role);
  const first = (role) => {
    const [id] = ids(role);
    assert.ok(id, `missing role ${role}`);
    return id;
  };
  const submit = (id, body) => actGame(room, id, body, ++now);
  const step = (id, options = {}) => submit(id, { kind: 'step', ...options });
  const actions = () => players.flatMap(({ id }) => {
    const action = view(id).action;
    return action ? [{ id, action }] : [];
  });
  const nextDeadline = () => {
    const remainingDeadline = room.game.current?.deadline;
    assert.ok(remainingDeadline > now, `no active deadline in ${room.game.period}`);
    now = remainingDeadline + 1;
    tickGame(room, now);
  };
  return { room, players, view, ids, first, actions, step, submit, nextDeadline };
}

test('dealing preserves the 13-role board and keeps other cards private', () => {
  const game = makeGame();
  const { players, view, ids, first } = game;
  assert.equal(ids('villager').length, 3);
  assert.equal(ids('idiot').length, 1);
  const commonView = view(first('villager'));
  assert.equal(commonView.phase, 'night');
  assert.equal(commonView.action, null);
  assert.ok(commonView.players.filter(({ id }) => id !== first('villager')).every((player) => !player.roleId && !player.role));
  const blackKing = view(first('blackKing'));
  assert.equal(blackKing.me.allies.length, 1);
  assert.match(JSON.stringify(blackKing.me.allies), new RegExp(`"${first('blackWolf')}"`));
  assert.ok(!JSON.stringify(blackKing.me.allies).includes(`"${first('whiteWolf')}"`));
  assert.equal(players.length, 13);
});

test('only paired players see their partner and Cupid keeps the good faction when pairing two others', () => {
  const { view, first, step } = makeGame();
  const cupid = first('cupid');
  const villager = first('villager');
  const seer = first('seer');
  const wolf = first('blackWolf');
  step(cupid, { targets: [seer, wolf] });

  assert.equal(view(cupid).me.faction, view(villager).me.faction);
  assert.equal(view(seer).me.faction, view(wolf).me.faction);
  assert.notEqual(view(cupid).me.faction, view(seer).me.faction);
  assert.equal(view(seer).me.partnerId, wolf);
  assert.equal(view(wolf).me.partnerId, seer);
  assert.ok(!view(cupid).me.partnerId);
  assert.ok(!view(villager).me.partnerId);
  assert.ok(view(villager).players.every((player) => !player.partnerId && !player.faction));
});

test('two wolf camps share one knife target, and guarding plus healing still kills', () => {
  const { room, view, ids, first, step } = makeGame();
  const [lover, partner, victim] = ids('villager');
  step(first('cupid'), { targets: [lover, partner] });
  assert.equal(view(lover).me.partnerId, partner);
  assert.equal(view(partner).me.partnerId, lover);
  assert.ok(!view(victim).me.partnerId);

  step(first('guard'), { target: victim });
  step(first('blackKing'), { target: victim });
  assert.match(view(first('blackWolf')).action.description, /本营已投/);
  assert.equal(view(first('whiteKing')).action, null);
  assert.doesNotMatch(JSON.stringify(view(first('whiteKing')).log), /本营已投/);
  step(first('blackWolf'), { target: victim });
  assert.doesNotMatch(JSON.stringify(view(first('whiteKing')).me.intel), /本营选中/);
  step(first('whiteKing'), { target: victim });
  step(first('whiteWolf'), { target: victim });
  const witchAction = view(first('witch')).action;
  assert.equal(witchAction.type, 'witch');
  assert.deepEqual(witchAction.healTargets.map(({ id }) => id), [victim]);
  step(first('witch'), { choice: 'heal', target: victim });
  step(first('seer'), { pass: true });

  assert.equal(room.game.people[victim].alive, false);
  assert.equal(view(victim).me.alive, false);
});

test('the night can be interrupted by the white wolf king and resolve chained skills', () => {
  const { view, first, step, submit } = makeGame();
  const whiteKing = first('whiteKing');
  const blackKing = first('blackKing');
  const hunter = first('hunter');
  const whiteWolf = first('whiteWolf');
  assert.equal(view(whiteKing).me.canExplode, true);
  submit(whiteKing, { kind: 'explode', target: blackKing });
  assert.equal(view(whiteKing).me.alive, false);
  assert.equal(view(blackKing).action.type, 'death');
  step(blackKing, { target: hunter });
  assert.equal(view(hunter).action.type, 'death');
  step(hunter, { target: whiteWolf });
  assert.equal(view(whiteWolf).me.alive, false);
  assert.equal(view(first('cupid')).action.type, 'cupid');
});

test('plays from dealing to the mixed lovers ending with sheriff enabled', () => {
  const { room, players, view, first, actions, step, nextDeadline } = makeGame(true);
  const cupid = first('cupid');
  const lover = first('whiteWolf');
  const idiot = first('idiot');
  let idiotSaved = false;
  let sheriffElected = false;
  step(cupid, { targets: [cupid, lover] });
  assert.equal(view(cupid).me.partnerId, lover);

  for (let count = 0; count < 850 && !room.game.winner; count++) {
    const [current] = actions();
    if (!current) {
      nextDeadline();
      continue;
    }

    const { id, action } = current;
    if (action.type === 'sheriffSignup') {
      step(id, { choice: id === cupid ? 'join' : 'pass' });
    } else if (action.type === 'sheriffVote') {
      step(id, { target: cupid });
    } else if (action.type === 'direction') {
      step(id, { choice: 'clockwise' });
    } else if (action.type === 'vote') {
      const extras = players.filter(({ id: other }) => other !== cupid && other !== lover && room.game.people[other].alive);
      const victim = extras.find(({ id: other }) => other === idiot)?.id ?? extras[0]?.id;
      step(id, victim && id !== victim ? { target: victim } : { pass: true });
    } else if (action.type === 'speak') {
      step(id);
    } else {
      step(id, { pass: true });
    }

    idiotSaved ||= Boolean(room.game.people[idiot].alive && room.game.people[idiot].disabledVote);
    sheriffElected ||= room.game.sheriffId === cupid;
  }

  assert.ok(idiotSaved, 'the idiot should survive the first day vote');
  assert.ok(sheriffElected, 'Cupid should be elected sheriff');
  assert.ok(room.game.winner, 'the game should reach a final verdict');
  const survivors = players.filter(({ id }) => view(id).me.alive).map(({ id }) => id);
  assert.deepEqual(new Set(survivors), new Set([cupid, lover]));
  assert.equal(view(cupid).phase, 'ended');
  assert.equal(view(cupid).winner.id, 'couple');
  assert.deepEqual(new Set(view(cupid).winner.playerIds), new Set([cupid, lover]));
});

async function openRoomApi(context) {
  const server = createAppServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(() => new Promise((resolve) => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;

  return async (route, { token, body } = {}) => {
    const headers = token ? { Authorization: `Bearer ${token}` } : {};
    if (body) headers['Content-Type'] = 'application/json';
    const response = await fetch(`${origin}/api${route}`, {
      method: body ? 'POST' : 'GET',
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, data: await response.json() };
  };
}

test('the HTTP room supports 13 sessions with host-only dealing and per-seat views', async (context) => {
  const api = await openRoomApi(context);
  const roomRequest = (route, options) => api(`/rooms${route}`, options);

  const created = await roomRequest('', { body: { name: '房主', sheriff: true } });
  assert.equal(created.status, 201);
  const { code, token } = created.data;
  const route = `/${code}`;
  assert.equal((await roomRequest(route)).status, 401);
  assert.equal((await roomRequest(`${route}/start`, { token, body: {} })).status, 409);

  const joined = await Promise.all(Array.from({ length: 12 }, (_, index) => (
    roomRequest(`${route}/join`, { body: { name: `来宾${index + 1}` } })
  )));
  assert.ok(joined.every(({ status }) => status === 201));
  assert.equal(new Set(joined.map(({ data }) => data.token)).size, 12);
  const guestToken = joined[0].data.token;
  assert.equal((await roomRequest(`${route}/start`, { token: guestToken, body: {} })).status, 403);

  const dealt = await roomRequest(`${route}/start`, { token, body: {} });
  assert.equal(dealt.status, 200);
  assert.equal(dealt.data.players.length, 13);
  assert.ok(dealt.data.game.me.roleId);
  const guest = await roomRequest(route, { token: guestToken });
  assert.equal(guest.status, 200);
  assert.notEqual(guest.data.selfId, dealt.data.selfId);
  assert.ok(guest.data.game.me.roleId);
  assert.ok(guest.data.game.players.filter(({ id }) => id !== guest.data.selfId).every((player) => !player.roleId && !player.role));
  assert.equal((await roomRequest(`${route}/settings`, { token, body: { sheriff: false } })).status, 409);
});

test('solo mode reserves twelve bot seats, keeps roles private, and starts a fresh round on replay', async (context) => {
  const api = await openRoomApi(context);
  const created = await api('/solo', { body: { name: '单人测试', sheriff: true } });
  assert.equal(created.status, 201);
  const { token, code } = created.data;
  const route = `/rooms/${code}`;

  const dealt = await api(route, { token });
  assert.equal(dealt.status, 200);
  assert.equal(dealt.data.mode, 'solo');
  assert.equal(dealt.data.round, 1);
  assert.equal(dealt.data.players.length, 13);
  assert.equal(dealt.data.players.filter((player) => player.bot).length, 12);
  assert.equal(dealt.data.game.players.filter((player) => player.bot).length, 12);
  assert.equal(dealt.data.hostId, dealt.data.selfId);
  assert.equal(dealt.data.inviteOrigin, null);
  assert.ok(dealt.data.game.players.filter((player) => player.bot).every((player) => !player.role));
  assert.equal((await api(`${route}/join`, { body: { name: '其他玩家' } })).status, 409);

  const replayed = await api(`${route}/reset`, { token, body: {} });
  assert.equal(replayed.status, 200);
  assert.equal(replayed.data.round, 2);
  assert.equal(replayed.data.selfId, dealt.data.selfId);
  assert.ok(replayed.data.game.me.roleId);

  const staleAction = await api(`${route}/action`, { token, body: { round: 1, kind: 'step' } });
  assert.equal(staleAction.status, 409);
});
