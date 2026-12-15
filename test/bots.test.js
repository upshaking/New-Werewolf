'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { advanceBots } = require('../bots.js');
const { actGame, getGameView, startGame } = require('../game.js');

const DEAL_TIME = 1_000_000;

function makeRoom({ sheriff = false, botDelayMs = 0, humanRole, finishDeal = true } = {}) {
  const players = Array.from({ length: 13 }, (_, index) => ({
    id: `p${index + 1}`, seat: index + 1, name: `席位${index + 1}`,
  }));
  const room = {
    players, hostId: players[0].id, game: null,
    settings: { sheriff, botDelayMs, turnSeconds: 45, speechSeconds: 60, announcementMs: 0 },
  };
  startGame(room, DEAL_TIME);
  if (finishDeal) {
    for (const { id } of players) {
      const [card] = getGameView(room, id).action.targets;
      actGame(room, id, { kind: 'step', target: card.id }, DEAL_TIME);
    }
    for (const { id } of players) actGame(room, id, { kind: 'step', choice: 'ready' }, DEAL_TIME);
  }
  const humanId = humanRole
    ? players.find(({ id }) => getGameView(room, id).me.roleId === humanRole).id
    : players[0].id;
  room.hostId = humanId;
  room.bots = new Set(players.filter(({ id }) => id !== humanId).map(({ id }) => id));
  return { room, humanId };
}

test('the human has all thirteen cards to choose from before the bots draw', () => {
  const { room, humanId } = makeRoom({ finishDeal: false });
  assert.equal(advanceBots(room, DEAL_TIME + 1), false);
  const draw = getGameView(room, humanId).action;
  assert.equal(draw.targets.length, 13);
  actGame(room, humanId, { kind: 'step', target: draw.targets[0].id }, DEAL_TIME + 2);
  assert.equal(advanceBots(room, DEAL_TIME + 3), true);
  const ready = getGameView(room, humanId).action;
  assert.equal(ready.type, 'ready');
  assert.equal(advanceBots(room, DEAL_TIME + 4), true);
  assert.equal(getGameView(room, humanId).deal.readyCount, 12);
  actGame(room, humanId, { kind: 'step', choice: 'ready' }, DEAL_TIME + 5);
  assert.equal(getGameView(room, humanId).phase, 'night');
});

test('bots wait for the human and give visible bot actions some thinking time', () => {
  const { room, humanId } = makeRoom({ humanRole: 'cupid', botDelayMs: 600 });
  assert.equal(advanceBots(room, DEAL_TIME + 50), false);
  const cupid = getGameView(room, humanId).action;
  assert.equal(cupid.type, 'cupid');
  actGame(room, humanId, { kind: 'step', turnId: cupid.id, targets: cupid.targets.slice(0, 2).map(({ id }) => id) }, DEAL_TIME + 60);

  const guardId = [...room.bots].find((id) => getGameView(room, id).action?.type === 'guard');
  assert.ok(guardId);
  assert.equal(advanceBots(room, DEAL_TIME + 100), false);
  assert.equal(advanceBots(room, DEAL_TIME + 699), false);
  assert.equal(advanceBots(room, DEAL_TIME + 700), true);
  assert.equal(getGameView(room, guardId).action, null);
});

test('a wolf bot follows an eligible target already chosen by its human packmate', () => {
  const { room, humanId } = makeRoom({ humanRole: 'blackKing' });
  assert.equal(advanceBots(room, DEAL_TIME + 1), true);
  assert.equal(advanceBots(room, DEAL_TIME + 2), true);
  const human = getGameView(room, humanId);
  assert.equal(human.action.type, 'wolfVote');
  const target = human.action.targets.find(({ id }) => id !== human.me.partnerId && id !== getGameView(room, human.me.allies[0]).me.partnerId);
  actGame(room, humanId, { kind: 'step', turnId: human.action.id, target: target.id }, DEAL_TIME + 3);
  assert.equal(advanceBots(room, DEAL_TIME + 4), true);
  assert.match(getGameView(room, humanId).me.intel.map(({ text }) => text).join('\n'), new RegExp(`本营选中 ${target.seat} 号`));
  for (const id of room.bots) {
    const view = getGameView(room, id);
    if (view.me.camp === '白狼营') assert.doesNotMatch(view.me.intel.map(({ text }) => text).join('\n'), /黑狼营票型/);
  }
});

test('one human and twelve bots can complete solo matches through a final result', () => {
  for (const sheriff of [false, true]) {
    const { room, humanId } = makeRoom({ sheriff, finishDeal: false });
    for (let step = 1; step < 550; step += 1) {
      const view = getGameView(room, humanId);
      if (view.winner) break;
      const now = DEAL_TIME + step;
      const { action } = view;
      if (!action) {
        assert.equal(advanceBots(room, now), true, `${view.phase} stalled on day ${view.day}`);
        continue;
      }

      let body;
      if (action.type === 'cupid') body = { targets: action.targets.slice(0, 2).map(({ id }) => id) };
      else if (action.options) body = { choice: action.options[0].value };
      else if (['draw', 'vote', 'wolfVote'].includes(action.type)) body = { target: action.targets[0].id };
      else body = { pass: true };
      actGame(room, humanId, { kind: 'step', turnId: action.id, ...body }, now);
    }
    const finished = getGameView(room, humanId);
    assert.equal(finished.phase, 'ended');
    assert.ok(finished.winner?.title);
    assert.ok(finished.players.every((player) => player.role && player.faction));
    assert.ok(finished.log.some(({ text }) => /^\d+ 号 席位\d+：/.test(text)), 'at least one computer player spoke');
  }
});
