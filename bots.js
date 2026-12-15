'use strict';

const { actGame, getGameView } = require('./game.js');

const pacing = new WeakMap();
const groupActions = new Set(['draw', 'ready', 'wolfVote', 'sheriffSignup', 'sheriffVote', 'vote']);
const wolfRoles = new Set(['黑狼', '黑狼王', '白狼', '白狼王']);

function evidenceFrom(view) {
  const inspected = new Set();
  const known = new Map(view.me.allies.map((id) => [id, 'wolf']));
  const pressure = new Map();
  const seerClaims = new Set();
  const playerAt = new Map(view.players.map((player) => [player.seat, player]));

  for (const player of view.players) {
    if (player.role) known.set(player.id, wolfRoles.has(player.role) ? 'wolf' : 'good');
  }
  for (const { text } of view.me.intel) {
    const match = /^查验 (\d+) 号 [\s\S]*：(非狼人|狼人)。$/.exec(text);
    const player = match && playerAt.get(Number(match[1]));
    if (player) {
      inspected.add(player.id);
      known.set(player.id, match[2] === '狼人' ? 'wolf' : 'good');
    }
  }

  const addPressure = (seat, points) => pressure.set(seat, (pressure.get(seat) ?? 0) + points);
  const seenClaims = new Set();
  for (const { day, text } of view.log) {
    if (day < view.day - 1) continue;
    if (text.startsWith('放逐票型：')) {
      for (const [, voter, target] of text.matchAll(/(\d+)→(\d+)/g)) {
        const targetFaction = known.get(playerAt.get(Number(target))?.id);
        addPressure(Number(target), 0.3);
        if (targetFaction === 'wolf') addPressure(Number(voter), -0.5);
        if (targetFaction === 'good') addPressure(Number(voter), 0.4);
      }
      continue;
    }

    const speaker = view.players.find((player) => text.startsWith(`${player.seat} 号 ${player.name}：`));
    if (!speaker) continue;
    const speech = text.slice(`${speaker.seat} 号 ${speaker.name}：`.length);
    const inspection = /查验(?:了)?\s*(\d+)\s*号[，,：:\s]*(?:结果是)?\s*(?:非狼人|狼人)/.exec(speech);
    const suspicion = /(?:怀疑|先听|想听|想投|会投)\s*(\d+)\s*号/.exec(speech);
    if (inspection && known.get(speaker.id) !== 'wolf') seerClaims.add(speaker.id);
    const claimedSeat = Number((inspection ?? suspicion)?.[1]);
    if (!playerAt.has(claimedSeat) || claimedSeat === speaker.seat) continue;
    const key = `${day}:${speaker.id}:${claimedSeat}`;
    if (!seenClaims.has(key)) {
      const points = inspection ? (inspection[0].includes('非狼人') ? -0.8 : 2.1) : 0.5;
      addPressure(claimedSeat, points);
      seenClaims.add(key);
    }
  }

  return { known, inspected, pressure, seerClaims };
}

function highestScore(candidates, score) {
  let highest;
  let bestScore = -Infinity;
  for (const candidate of candidates) {
    const value = score(candidate) + Math.random();
    if (value > bestScore) {
      highest = candidate;
      bestScore = value;
    }
  }
  return highest;
}

function removalTarget(view, targets, evidence) {
  const { me, day } = view;
  const pool = targets.filter(({ id }) => id !== me.partnerId && (me.faction === '情侣阵营' || !me.allies.includes(id)));
  return highestScore(pool, ({ id, seat }) => {
    const faction = evidence.known.get(id);
    const pressure = evidence.pressure.get(seat) ?? 0;
    const claimedSeer = evidence.seerClaims.has(id);
    const tieBreaker = ((seat * 7 + day * 5) % 13) / 20;
    if (me.faction === '狼人') return (faction === 'wolf' ? -10 : 0) + (claimedSeer ? 5 : 0) + pressure * 0.5 + tieBreaker;
    if (me.faction === '情侣阵营') return pressure * 0.9 + tieBreaker;
    return (faction === 'wolf' ? 10 : faction === 'good' ? -5 : 0) + pressure + tieBreaker;
  });
}

function protectedTarget(view, targets, evidence, ownId) {
  return highestScore(targets, ({ id, seat }) => {
    const faction = evidence.known.get(id);
    const aligned = view.me.faction === '狼人' ? 'wolf' : 'good';
    if (id === view.me.partnerId) return 20;
    if (id === ownId) return 4.2;
    const badge = view.players.find((player) => player.id === id)?.badge ? 1 : 0;
    const claim = evidence.seerClaims.has(id) && aligned === 'good' ? 2 : 0;
    return (faction === aligned ? 4 : faction ? -6 : 0) - (evidence.pressure.get(seat) ?? 0) * 0.25 + badge + claim;
  });
}

function chooseWitchAction(view, evidence) {
  const { healTargets, poisonTargets } = view.action;
  const heal = protectedTarget(view, healTargets.filter(({ id }) => evidence.known.get(id) !== 'wolf' || id === view.me.partnerId), evidence);
  if (heal && (heal.id === view.me.partnerId || evidence.seerClaims.has(heal.id) || Math.random() < 0.65)) {
    return { choice: 'heal', target: heal.id };
  }
  const poisonPool = poisonTargets.filter(({ id }) => evidence.known.get(id) !== 'good' || view.me.faction === '情侣阵营');
  const poison = removalTarget(view, poisonPool, evidence);
  if (poison && (evidence.known.get(poison.id) === 'wolf' || (view.day > 1 && Math.random() < 0.65))) {
    return { choice: 'poison', target: poison.id };
  }
  return { pass: true };
}

function speechFor(view, evidence, ownId) {
  if (view.phase === 'lastWords') {
    return ['我先退场了，大家回看票型再做决定。', '最后提醒一下，下一轮留意改口和跟票。', '我的遗言就这些，别把刀口直接当成身份。'][view.day % 3];
  }
  if (view.phase === 'sheriffSpeech') {
    return ['我想竞选警长，重点是让大家把投票理由讲清楚。', '我愿意拿警徽安排发言，后置位可以补充前面的疑点。', '我会回顾票型和发言，欢迎大家公开说说看法。'][view.players.find(({ id }) => id === ownId).seat % 3];
  }
  const living = view.players.filter(({ id, alive }) => id !== ownId && alive);
  const target = removalTarget(view, living, evidence);
  if (view.me.roleId === 'seer' && view.me.faction === '好人') {
    const wolf = living.find(({ id }) => evidence.inspected.has(id) && evidence.known.get(id) === 'wolf');
    if (wolf) return `我查验了 ${wolf.seat} 号，结果是狼人。今天我会优先投这一票。`;
  }
  if (!target) return '我想先梳理一下已经发生的事，之后看票型。';
  const seat = view.players.find(({ id }) => id === ownId).seat;
  const lines = [
    `我想听 ${target.seat} 号多说一点，尤其是这轮的投票理由。`,
    `目前我怀疑 ${target.seat} 号，等其他人的发言再决定。`,
    `我会留意 ${target.seat} 号的解释。大家投票前可以说清楚依据。`,
    `这轮我先听 ${target.seat} 号的判断，后面再一起看票型。`,
  ];
  return lines[(seat + view.day + Math.floor(Math.random() * lines.length)) % lines.length];
}

function chooseAction(view, ownId) {
  const { action } = view;
  if (action.type === 'draw') return { target: action.targets[Math.floor(Math.random() * action.targets.length)].id };
  if (action.type === 'ready') return { choice: 'ready' };
  if (action.type === 'cupid') {
    const pool = [...action.targets];
    const take = () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0].id;
    return { targets: [take(), take()] };
  }
  if (action.type === 'sheriffSignup') return { choice: Math.random() < 0.28 ? 'join' : 'pass' };
  if (action.type === 'direction') return { choice: Math.random() < 0.5 ? 'clockwise' : 'counterclockwise' };

  const evidence = evidenceFrom(view);
  let target;
  switch (action.type) {
    case 'speak': return { text: speechFor(view, evidence, ownId) };
    case 'witch': return chooseWitchAction(view, evidence);
    case 'guard':
      target = protectedTarget(view, action.targets, evidence, Math.random() < 0.3 ? ownId : undefined);
      break;
    case 'sheriffVote':
    case 'badge':
      target = protectedTarget(view, action.targets, evidence);
      break;
    case 'seer': {
      const unknown = action.targets.filter(({ id }) => !evidence.known.has(id));
      target = highestScore(unknown, ({ seat }) => evidence.pressure.get(seat) ?? 0);
      break;
    }
    case 'wolfVote': {
      const vote = /本营已投：[\s\S]*?选择 (\d+) 号/.exec(action.description);
      target = vote && action.targets.find(({ id, seat }) => seat === Number(vote[1]) && id !== view.me.partnerId);
      target ||= removalTarget(view, action.targets, evidence);
      break;
    }
    default:
      target = removalTarget(view, action.targets, evidence);
  }
  return target ? { target: target.id } : { pass: true };
}

function possibleBlast(view) {
  if (!view.me.canExplode || view.me.partnerId || view.action.type !== 'vote') return undefined;
  const alive = view.players.filter((player) => player.alive);
  if (alive.length > 5 || !alive.some(({ id }) => view.me.allies.includes(id))) return undefined;
  if (Math.random() >= 0.15) return undefined;
  const evidence = evidenceFrom(view);
  return view.explodeTargets.find(({ id }) => evidence.known.get(id) === 'good' || evidence.seerClaims.has(id));
}

function advanceBots(room, now = Date.now()) {
  if (!room.game || !room.bots?.size) return false;

  let waiting = pacing.get(room);
  if (waiting?.game === room.game && now < waiting.readyAt) return false;

  const active = [...room.bots].map((id) => ({ id, view: getGameView(room, id) })).filter(({ view }) => view.action);
  if (!active.length) {
    pacing.delete(room);
    return false;
  }
  if (active[0].view.deal?.stage === 'draw' && active[0].view.deal.drawnCount === 0) return false;
  const { action } = active[0].view;
  if (now >= action.deadline) return false;
  if (waiting?.game !== room.game || waiting.turnId !== action.id) {
    const baseDelay = room.settings.botDelayMs ?? 600;
    const delay = action.type === 'speak' ? Math.round(baseDelay * 1.5) : baseDelay;
    waiting = { game: room.game, turnId: action.id, readyAt: Math.min(now + delay, action.deadline - 100) };
    pacing.set(room, waiting);
    if (now < waiting.readyAt) return false;
  }

  const group = groupActions.has(action.type) ? active : active.slice(0, 1);
  for (const { id } of group) {
    const view = getGameView(room, id);
    if (view.action?.id !== action.id) break;
    const blast = possibleBlast(view);
    if (blast) {
      actGame(room, id, { kind: 'explode', target: blast.id }, now);
      break;
    }
    actGame(room, id, { kind: 'step', turnId: action.id, ...chooseAction(view, id) }, now);
  }
  pacing.delete(room);
  return true;
}

module.exports = { advanceBots };
