'use strict';

const { randomInt } = require('node:crypto');

const ROLES = {
  villager: { name: '平民', text: '白天发言、投票，和好人一起找出狼人。' },
  seer: { name: '预言家', text: '每晚可以查看一名其他玩家是否为狼人。' },
  witch: { name: '女巫', text: '拥有一瓶解药和一瓶毒药。每夜最多使用一瓶，不能自救。' },
  guard: { name: '守卫', text: '每晚可守护一人，包括自己。不能连续两晚守护同一人。' },
  hunter: { name: '猎人', text: '被狼刀、放逐或黑狼王带走时，可以开枪带走一人。' },
  idiot: { name: '白痴', text: '第一次被放逐时翻牌免死，此后依然可以发言，失去投票权。' },
  cupid: { name: '丘比特', text: '首夜选两人成为情侣，也可以选自己。通常随好人判胜。' },
  blackKing: { name: '黑狼王', camp: 'black', text: '参与黑狼营选刀。死亡后可以带走一人。' },
  blackWolf: { name: '黑狼', camp: 'black', text: '与黑狼营队友夜间选刀，与白狼营共享胜负。' },
  whiteKing: { name: '白狼王', camp: 'white', text: '参与白狼营选刀。存活时可以自爆，带走任意一名其他存活玩家。' },
  whiteWolf: { name: '白狼', camp: 'white', text: '与白狼营队友夜间选刀，与黑狼营共享胜负。' },
};

const DECK = ['villager', 'villager', 'villager', 'seer', 'witch', 'guard', 'hunter', 'idiot', 'cupid', 'blackKing', 'blackWolf', 'whiteKing', 'whiteWolf'];
const CAMPS = { black: '黑狼营', white: '白狼营' };
const FACTIONS = { good: '好人', wolves: '狼人', couple: '情侣阵营' };
const SPEECH = new Set(['discussion', 'sheriffSpeech', 'runoffSpeech', 'lastWords']);
const AFTER_DEATH = new Set(['lastWords', 'badge']);

function task(type, data = {}) {
  return { type, ...data };
}

function permutation(values) {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = randomInt(index + 1);
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

function people(room) {
  return room.players.map(player => room.game.people[player.id]);
}

function living(room) {
  return people(room).filter(person => person.alive);
}

function roleCamp(person) {
  return ROLES[person.role].camp;
}

function faction(person, game) {
  const partner = game.people[person.partnerId];
  if (partner && Boolean(roleCamp(person)) !== Boolean(roleCamp(partner))) return 'couple';
  return roleCamp(person) ? 'wolves' : 'good';
}

function seatRef(person) {
  return { id: person.id, name: person.name, seat: person.seat };
}

function nameOf(person) {
  return `${person.seat} 号 ${person.name}`;
}

function log(game, text) {
  game.log.push({ id: ++game.logId, day: game.day, text });
  if (game.log.length > 150) game.log.shift();
}

function intel(person, game, text) {
  person.intel.push({ day: game.day, text });
  if (person.intel.length > 30) person.intel.shift();
}

function startGame(room, now = Date.now()) {
  if (room.game) throw new Error('本房间已经开局。');
  if (room.players.length !== DECK.length) throw new Error('满 13 人才能开始发牌。');
  const roles = permutation(DECK);
  const seats = Object.fromEntries(room.players.map((player, index) => [player.id, {
    ...seatRef(player), role: roles[index], alive: true, publicAlive: true, revealed: false,
    partnerId: null, disabledVote: false, intel: [],
  }]));
  room.game = {
    people: seats, period: 'night', day: 0, sheriffId: null, current: null, serial: 0,
    tasks: [task('beginNight')], deathSkills: [], dayDeaths: [], night: null,
    guardPrevious: null, healUsed: false, poisonUsed: false, winner: null,
    log: [], logId: 0,
  };
  log(room.game, '身份已经发放。请私下查看自己的身份。');
  advance(room, now);
}

function deathTargets(room, person) {
  return living(room).filter(other => other.id !== person.id);
}

function deathSkill(person, causes) {
  if (person.role === 'blackKing') return true;
  const canShoot = causes.some(cause => ['knife', 'exile', 'blackSkill'].includes(cause));
  const cannotShoot = causes.some(cause => ['poison', 'whiteBlast', 'grief'].includes(cause));
  return person.role === 'hunter' && canShoot && !cannotShoot;
}

function kill(room, entries, { publicIds = [] } = {}) {
  const game = room.game;
  const killed = new Map();
  for (const { id, cause } of entries) {
    if (!game.people[id]?.alive) continue;
    if (!killed.has(id)) killed.set(id, []);
    killed.get(id).push(cause);
  }
  for (const [id] of killed) {
    const partnerId = game.people[id].partnerId;
    if (game.people[partnerId]?.alive && !killed.has(partnerId)) killed.set(partnerId, ['grief']);
  }
  for (const [id, causes] of killed) {
    const person = game.people[id];
    const announced = game.period === 'day' || publicIds.includes(id);
    person.alive = false;
    if (announced) person.publicAlive = false;
    if (game.period === 'night') game.night.deaths.push(id);
    else game.dayDeaths.push(id);
    if (deathSkill(person, causes)) game.deathSkills.push(task('death', { actor: id }));
  }
  const dayDeaths = [...killed.keys()].filter(id => game.period === 'day' && !publicIds.includes(id));
  if (dayDeaths.length) log(game, `${dayDeaths.map(id => nameOf(game.people[id])).join('、')} 出局。`);
}

function checkWin(room) {
  const game = room.game;
  const surviving = new Set(living(room).map(person => faction(person, game)));
  if (surviving.size > 1) return false;
  const id = [...surviving][0] ?? 'draw';
  const winnerNames = { good: '好人胜利', wolves: '狼人胜利', couple: '情侣胜利', draw: '和局' };
  const details = {
    good: '存活玩家全部属于好人阵营。', wolves: '存活玩家全部属于狼人阵营，黑狼营与白狼营共享胜利。',
    couple: '场上只剩组成独立阵营的两位情侣。丘比特只有亲自成为这对情侣的一员，才随他们获胜。',
    draw: '所有玩家均已出局。',
  };
  game.winner = {
    id, title: winnerNames[id], description: details[id],
    playerIds: people(room).filter(person => faction(person, game) === id).map(person => person.id),
  };
  game.current = null;
  game.tasks = [];
  log(game, game.winner.title);
  return true;
}

function afterDeaths(room, ids, allowLastWords) {
  const game = room.game;
  const ordered = [...new Set(ids)].sort((left, right) => game.people[left].seat - game.people[right].seat);
  const steps = allowLastWords ? ordered.map(id => task('lastWords', { actor: id })) : [];
  if (ordered.includes(game.sheriffId)) steps.push(task('badge', { actor: game.sheriffId }));
  return steps;
}

function startNight(room) {
  const game = room.game;
  game.day += 1;
  game.period = 'night';
  game.night = { guard: null, knives: { black: null, white: null }, heal: null, poison: null, deaths: [], announcements: [] };
  log(game, `第 ${game.day} 夜开始。`);
  const steps = [task('guard'), task('wolfVote', { camp: 'black' }), task('wolfVote', { camp: 'white' }), task('witch'), task('seer'), task('nightDeaths'), task('dawn')];
  if (game.day === 1) steps.unshift(task('cupid'));
  game.tasks.unshift(...steps);
}

function nightDeaths(room) {
  const game = room.game;
  const night = game.night;
  const victims = [];
  game.guardPrevious = night.guard;
  for (const id of knifeTargets(room)) {
    const guarded = night.guard === id;
    const healed = night.heal === id;
    if (guarded === healed) victims.push({ id, cause: 'knife' });
  }
  if (night.poison) victims.push({ id: night.poison, cause: 'poison' });
  kill(room, victims);
}

function showDawn(room) {
  const game = room.game;
  game.period = 'day';
  const unannounced = game.night.deaths.map(id => game.people[id]).filter(person => person.publicAlive);
  if (unannounced.length) log(game, `天亮了。昨夜出局：${unannounced.map(nameOf).join('、')}。`);
  else log(game, game.night.deaths.length ? '天亮了。昨夜的出局玩家已公告。' : '天亮了。昨夜是平安夜。');
  for (const person of unannounced) person.publicAlive = false;
  for (const { actor, text } of game.night.announcements) {
    game.people[actor].revealed = true;
    log(game, text);
  }
  if (checkWin(room)) return;
  const politicalSteps = game.day === 1 && room.settings.sheriff ? [task('sheriffSignup')] : [];
  game.tasks.unshift(...afterDeaths(room, game.night.deaths, game.day === 1), ...politicalSteps, task('prepareDiscussion'));
}

function prepareDiscussion(room) {
  const game = room.game;
  if (game.people[game.sheriffId]?.alive) game.tasks.unshift(task('direction', { actor: game.sheriffId }));
  else enqueueDiscussion(room, 'clockwise');
}

function enqueueDiscussion(room, direction) {
  const game = room.game;
  let order = living(room).sort((left, right) => left.seat - right.seat);
  if (direction === 'counterclockwise') order = order.reverse();
  const sheriffIndex = order.findIndex(person => person.id === game.sheriffId);
  if (sheriffIndex !== -1) order = [...order.slice(sheriffIndex + 1), ...order.slice(0, sheriffIndex + 1)];
  game.tasks.unshift(...order.map(person => task('discussion', { actor: person.id })), task('vote'));
}

function voteCapable(person) {
  return person.alive && !person.disabledVote;
}

function turnActors(room, step) {
  const alive = living(room);
  if (['cupid', 'guard', 'witch', 'seer'].includes(step.type)) return alive.filter(person => person.role === step.type);
  if (step.type === 'wolfVote') return alive.filter(person => roleCamp(person) === step.camp);
  if (step.type === 'sheriffSignup') return alive;
  if (['sheriffVote', 'sheriffRunoff'].includes(step.type)) return alive.filter(person => voteCapable(person) && !step.originalCandidates.includes(person.id));
  if (step.type === 'vote') return alive.filter(voteCapable);
  if (step.type === 'voteRunoff') return alive.filter(person => voteCapable(person) && !step.candidates.includes(person.id));
  const actor = room.game.people[step.actor];
  if (!actor) return [];
  if (step.type === 'badge') return room.game.sheriffId === actor.id && !actor.alive ? [actor] : [];
  if (step.type === 'lastWords' || step.type === 'death') return [actor];
  return actor.alive ? [actor] : [];
}

function knifeTargets(room) {
  return [...new Set(Object.values(room.game.night.knives))].filter(id => room.game.people[id]?.alive);
}

function decision(room, step, person) {
  const game = room.game;
  const alive = living(room);
  const common = { id: step.id, deadline: step.deadline, canPass: true };
  const options = (type, title, items, canPass = true) => ({ ...common, type, title, options: items, canPass });
  const pick = (type, title, candidates, description = '', configuration = {}) => ({
    ...common, type, title, description, targets: candidates.map(seatRef), min: 1, max: 1, ...configuration,
  });
  switch (step.type) {
    case 'cupid': return pick('cupid', '选择两位情侣', alive, '可以把自己选为其中一位。', { min: 2, max: 2, canPass: false });
    case 'guard': return pick('guard', '选择守护对象', alive.filter(other => other.id !== game.guardPrevious), '今晚也可以空守。');
    case 'wolfVote': {
      const targets = alive.filter(other => roleCamp(other) !== step.camp);
      const submitted = step.submitted ?? {};
      const votes = alive.filter(other => roleCamp(other) === step.camp && Object.hasOwn(submitted, other.id)).map(voter => {
        const target = targets.find(other => other.id === submitted[voter.id].target);
        return target ? `${voter.seat} 号选择 ${target.seat} 号` : `${voter.seat} 号弃权`;
      });
      const summary = votes.length ? ` 本营已投：${votes.join('、')}。` : '';
      return pick('wolfVote', `${CAMPS[step.camp]}选刀`, targets, `同营只产生一个刀口，最高票平票则空刀。${summary}`);
    }
    case 'witch': {
      const attacked = knifeTargets(room);
      const heal = alive.filter(other => !game.healUsed && other.id !== person.id && attacked.includes(other.id));
      const poison = alive.filter(other => !game.poisonUsed && other.id !== person.id);
      const list = attacked.map(id => nameOf(game.people[id])).join('、');
      return { ...common, type: 'witch', title: '决定是否使用药剂', description: game.healUsed ? '解药已经使用。' : list ? `本夜刀口：${list}。` : '本夜没有刀口。', healTargets: heal.map(seatRef), poisonTargets: poison.map(seatRef) };
    }
    case 'seer': return pick('seer', '选择查验对象', alive.filter(other => other.id !== person.id));
    case 'sheriffSignup': return options('sheriffSignup', '是否报名竞选警长？', [{ value: 'join', label: '报名竞选' }, { value: 'pass', label: '留在警下' }], false);
    case 'sheriffVote':
    case 'sheriffRunoff': return pick('sheriffVote', step.type === 'sheriffRunoff' ? '警长竞选复投' : '投票选出警长', alive.filter(other => step.candidates.includes(other.id)));
    case 'direction': return options('direction', '决定发言方向', [{ value: 'clockwise', label: '顺座位号' }, { value: 'counterclockwise', label: '逆座位号' }], false);
    case 'vote':
    case 'voteRunoff': return pick('vote', step.type === 'voteRunoff' ? '放逐复投' : '选择放逐对象', alive.filter(other => other.id !== person.id && other.id !== person.partnerId && (!step.candidates || step.candidates.includes(other.id))));
    case 'death': return pick('death', person.role === 'hunter' ? '是否开枪？' : '是否发动黑狼王技能？', deathTargets(room, person), '可以选择一名存活玩家带走。');
    case 'badge': return pick('badge', '移交警徽', alive, '跳过会撕毁警徽。');
    default: return { ...common, type: 'speak', title: step.type === 'lastWords' ? '发表遗言' : '轮到你发言', description: '可以发送文字发言，完成后结束本轮。' };
  }
}

function usableAction(action) {
  if (action.type === 'witch') return action.healTargets.length + action.poisonTargets.length > 0;
  return !action.targets || action.targets.length >= action.min;
}

function actionable(room, step) {
  return turnActors(room, step).filter(actor => usableAction(decision(room, step, actor)));
}

function arm(room, step, now) {
  const fallback = SPEECH.has(step.type) ? 45 : 30;
  const seconds = Number(SPEECH.has(step.type) ? room.settings.speechSeconds : room.settings.turnSeconds);
  step.deadline = now + (Number.isFinite(seconds) && seconds > 0 ? seconds : fallback) * 1000;
  step.id = ++room.game.serial;
  step.submitted = Object.create(null);
  room.game.current = step;
}

function advance(room, now) {
  const game = room.game;
  while (!game.current && !game.winner) {
    if (game.deathSkills.length) {
      game.deathSkills.sort((left, right) => game.people[left.actor].seat - game.people[right.actor].seat);
      const death = game.deathSkills.shift();
      if (deathTargets(room, game.people[death.actor]).length) arm(room, death, now);
      continue;
    }
    if (game.period === 'day' && game.dayDeaths.length) {
      const ids = game.dayDeaths.splice(0);
      if (checkWin(room)) return;
      game.tasks.unshift(...afterDeaths(room, ids, true));
    }
    const step = game.tasks.shift();
    if (!step) return;
    if (step.type === 'beginNight') startNight(room);
    else if (step.type === 'nightDeaths') nightDeaths(room);
    else if (step.type === 'dawn') showDawn(room);
    else if (step.type === 'prepareDiscussion') prepareDiscussion(room);
    else {
      if (step.submitted) {
        step.deadline = now + Math.max(0, step.remaining);
        game.current = step;
      } else arm(room, step, now);
      if (!actionable(room, step).some(actor => !Object.hasOwn(step.submitted, actor.id))) completeTurn(room);
    }
  }
}

function countedVotes(room, step) {
  const entries = [];
  const tally = new Map();
  for (const voter of actionable(room, step)) {
    const id = step.submitted[voter.id]?.target;
    const target = decision(room, step, voter).targets.find(option => option.id === id);
    const weightedVote = ['vote', 'voteRunoff'].includes(step.type) && room.game.sheriffId === voter.id;
    const weight = weightedVote ? 1.5 : 1;
    if (target) {
      tally.set(id, (tally.get(id) ?? 0) + weight);
      entries.push(`${voter.seat}→${target.seat}${weightedVote ? '（1.5票）' : ''}`);
    } else entries.push(`${voter.seat}弃权`);
  }
  const max = Math.max(0, ...tally.values());
  return { highest: [...tally.entries()].filter(([, votes]) => votes === max).map(([id]) => id), entries };
}

function pair(room, step) {
  const game = room.game;
  const [cupid] = turnActors(room, step);
  if (!cupid) return;
  const chosen = step.submitted[cupid.id]?.targets;
  const valid = chosen?.length === 2 && chosen.every(id => game.people[id]?.alive);
  const [first, second] = valid ? chosen : permutation(living(room).map(person => person.id)).slice(0, 2);
  if (!first || !second) return;
  game.people[first].partnerId = second;
  game.people[second].partnerId = first;
  intel(cupid, game, `你配对了 ${nameOf(game.people[first])} 和 ${nameOf(game.people[second])}。`);
}

function announceSkill(room, actor, target) {
  const game = room.game;
  const shooter = game.people[actor];
  const action = shooter.role === 'hunter' ? '开枪带走' : '发动技能带走';
  const text = `${nameOf(shooter)}（${ROLES[shooter.role].name}）${action} ${nameOf(game.people[target])}。`;
  if (game.period === 'night') game.night.announcements.push({ actor, text });
  else {
    shooter.revealed = true;
    log(game, text);
  }
  kill(room, [{ id: target, cause: shooter.role === 'hunter' ? 'hunterSkill' : 'blackSkill' }]);
}

function finishElection(room, step) {
  const game = room.game;
  const { highest, entries } = countedVotes(room, step);
  if (entries.length) log(game, `警长票型：${entries.join('、')}。`);
  if (highest.length === 1) {
    game.sheriffId = highest[0];
    log(game, `${nameOf(game.people[game.sheriffId])} 当选警长。`);
  } else if (highest.length > 1 && step.type === 'sheriffVote') {
    log(game, '警长竞选出现平票，进入复投。');
    game.tasks.unshift(task('sheriffRunoff', { candidates: highest, originalCandidates: step.originalCandidates }));
  } else log(game, '本局无警长。');
}

function finishExile(room, step) {
  const game = room.game;
  const { highest, entries } = countedVotes(room, step);
  if (entries.length) log(game, `放逐票型：${entries.join('、')}。`);
  if (highest.length > 1 && step.type === 'vote') {
    log(game, '最高票平票，候选人发言后复投。');
    game.tasks.unshift(...highest.map(actor => task('runoffSpeech', { actor })), task('voteRunoff', { candidates: highest }));
    return;
  }
  if (highest.length === 1) {
    const target = game.people[highest[0]];
    if (target.role === 'idiot' && !target.revealed) {
      target.revealed = true;
      target.disabledVote = true;
      log(game, `${nameOf(target)} 翻牌公开白痴身份，免除今天的放逐。`);
    } else kill(room, [{ id: target.id, cause: 'exile' }]);
  } else log(game, '今天无人被放逐。');
  game.tasks.unshift(task('beginNight'));
}

function completeTurn(room) {
  const game = room.game;
  const step = game.current;
  const { type } = step;
  const actor = turnActors(room, step)[0];
  const response = step.submitted[step.actor ?? actor?.id];
  game.current = null;
  switch (type) {
    case 'cupid': pair(room, step); break;
    case 'guard': game.night.guard = response?.target ?? null; break;
    case 'wolfVote': {
      const { highest, entries } = countedVotes(room, step);
      const knife = highest.length === 1 ? highest[0] : null;
      game.night.knives[step.camp] = knife;
      for (const person of turnActors(room, step)) {
        if (entries.length) intel(person, game, `${CAMPS[step.camp]}票型：${entries.join('、')}。`);
        intel(person, game, knife ? `本营选中 ${nameOf(game.people[knife])}。` : '本营今晚空刀。');
      }
      break;
    }
    case 'witch':
      if (response?.choice === 'heal') {
        game.healUsed = true;
        game.night.heal = response.target;
      }
      if (response?.choice === 'poison') {
        game.poisonUsed = true;
        game.night.poison = response.target;
      }
      break;
    case 'seer':
      if (actor && response?.target) {
        const target = game.people[response.target];
        intel(actor, game, `查验 ${nameOf(target)}：${roleCamp(target) ? '狼人' : '非狼人'}。`);
      }
      break;
    case 'sheriffSignup': {
      const candidates = turnActors(room, step).filter(person => step.submitted[person.id]?.choice === 'join').map(person => person.id);
      if (!candidates.length) log(game, '无人报名竞选警长。');
      else {
        log(game, `警长候选人：${candidates.map(id => nameOf(game.people[id])).join('、')}。`);
        game.tasks.unshift(...candidates.map(id => task('sheriffSpeech', { actor: id })), task('sheriffVote', { candidates, originalCandidates: candidates }));
      }
      break;
    }
    case 'sheriffVote':
    case 'sheriffRunoff': finishElection(room, step); break;
    case 'direction': enqueueDiscussion(room, response?.choice ?? 'clockwise'); break;
    case 'vote':
    case 'voteRunoff': finishExile(room, step); break;
    case 'death':
      if (response?.target && game.people[response.target]?.alive) announceSkill(room, step.actor, response.target);
      break;
    case 'badge':
      if (game.sheriffId === step.actor) {
        game.sheriffId = game.people[response?.target]?.alive ? response.target : null;
        log(game, game.sheriffId ? `警徽交给 ${nameOf(game.people[game.sheriffId])}。` : '警徽撕毁，本局不再补选。');
      }
      break;
  }
}

function tickGame(room, now = Date.now()) {
  if (!room.game?.current || now < room.game.current.deadline) return false;
  completeTurn(room);
  advance(room, now);
  return true;
}

function explode(room, player, target, now) {
  const game = room.game;
  if (player.role !== 'whiteKing' || !player.alive) throw new Error('你当前不能发动自爆。');
  const others = deathTargets(room, player);
  if (others.length && !others.some(person => person.id === target)) throw new Error('该目标当前无法选择。');
  if (!others.length && target != null) throw new Error('场上没有可选的其他玩家。');
  const interrupted = game.current;
  game.current = null;
  if (interrupted?.type === 'death') game.deathSkills.push(interrupted);
  if (game.period === 'day') game.tasks = [...game.tasks.filter(step => AFTER_DEATH.has(step.type)), task('beginNight')];
  if (interrupted && (game.period === 'night' || AFTER_DEATH.has(interrupted.type)) && interrupted.type !== 'death') {
    interrupted.remaining = Math.max(0, interrupted.deadline - now);
    game.tasks.unshift(interrupted);
  }
  player.revealed = true;
  log(game, `${nameOf(player)} 公开白狼王身份并自爆${target ? `，带走 ${nameOf(game.people[target])}` : ''}。`);
  const entries = [{ id: player.id, cause: 'whiteBlast' }];
  if (target) entries.push({ id: target, cause: 'whiteBlast' });
  kill(room, entries, { publicIds: entries.map(entry => entry.id) });
  advance(room, now);
}

function validateSelection(action, body) {
  if (body.pass === true) {
    if (!action.canPass) throw new Error('请先完成本回合的选择。');
    return {};
  }
  if (action.type === 'speak') return {};
  if (action.options) {
    if (!action.options.some(option => option.value === body.choice)) throw new Error('请选择一个有效的选项。');
    return { choice: body.choice };
  }
  if (action.type === 'witch') {
    const options = { heal: action.healTargets, poison: action.poisonTargets };
    const candidates = Object.hasOwn(options, body.choice) ? options[body.choice] : [];
    if (!candidates.some(target => target.id === body.target)) throw new Error('当前不能对该目标使用这瓶药。');
    return { choice: body.choice, target: body.target };
  }
  if (action.type === 'cupid') {
    if (!Array.isArray(body.targets) || body.targets.length !== 2 || new Set(body.targets).size !== 2 || !body.targets.every(id => action.targets.some(target => target.id === id))) {
      throw new Error('请选择两名不同的存活玩家。');
    }
    return { targets: body.targets };
  }
  if (!action.targets.some(target => target.id === body.target)) throw new Error('请选择一个有效的目标。');
  return { target: body.target };
}

function say(game, step, player, text) {
  if (!SPEECH.has(step.type)) throw new Error('当前不是发言环节。');
  if (typeof text !== 'string' || !text.trim() || text.trim().length > 500) throw new Error('请输入 1 到 500 字的发言。');
  log(game, `${nameOf(player)}：${text.trim()}`);
}

function actGame(room, playerId, body, now = Date.now()) {
  const game = room.game;
  if (!game || game.winner) throw new Error('当前没有进行中的游戏。');
  tickGame(room, now);
  if (game.winner) throw new Error('游戏已经结束。');
  const player = game.people[playerId];
  if (!player) throw new Error('你不在本局游戏中。');
  if (body.kind === 'explode') return explode(room, player, body.target, now);
  const step = game.current;
  if (!step || (body.turnId != null && body.turnId !== step.id) || !actionable(room, step).some(actor => actor.id === playerId) || Object.hasOwn(step.submitted, playerId)) {
    throw new Error('当前没有可以由你提交的行动。');
  }
  if (body.kind === 'say') return say(game, step, player, body.text);
  if (body.kind !== 'step') throw new Error('无法识别这项操作。');
  const action = decision(room, step, player);
  const submitted = validateSelection(action, body);
  if (action.type === 'speak' && body.text != null) {
    if (typeof body.text !== 'string') throw new Error('发言必须是文字。');
    if (body.text.trim()) say(game, step, player, body.text);
  }
  step.submitted[playerId] = submitted;
  if (actionable(room, step).every(actor => Object.hasOwn(step.submitted, actor.id))) {
    completeTurn(room);
    advance(room, now);
  }
}

function describePhase(game) {
  if (game.winner) return ['ended', '对局结束', game.winner.description];
  if (game.period === 'night') return ['night', `第 ${game.day} 夜`, '夜间行动正在进行。请等待自己的行动提示。'];
  const type = game.current?.type;
  const phases = {
    sheriffSignup: ['sheriffSignup', '警长竞选 · 报名', '存活玩家可报名竞选警长。'],
    sheriffSpeech: ['sheriffSpeech', '警长竞选 · 发言', '候选人轮流发言。'],
    sheriffVote: ['sheriffVote', '警长竞选 · 投票', '警下玩家在候选人中投票。'],
    sheriffRunoff: ['sheriffVote', '警长竞选 · 复投', '警下玩家在平票候选人中复投。'],
    direction: ['discussion', '选择发言方向', '等待警长安排发言顺序。'],
    discussion: ['discussion', '白天发言', '按座位顺序依次发言。'],
    vote: ['vote', '放逐投票', '有投票资格的玩家选择放逐对象。'],
    runoffSpeech: ['discussion', '放逐复投 · 发言', '平票玩家依次发言。'],
    voteRunoff: ['vote', '放逐复投', '有资格的玩家在平票候选人中复投。'],
    badge: ['badge', '处理警徽', '出局的警长选择转交或撕毁警徽。'],
    lastWords: ['lastWords', '发表遗言', '符合规则的出局玩家依次发言。'],
    death: ['resolution', '结算出局技能', '正在处理死亡连锁。'],
  };
  return phases[type] ?? ['resolution', '白天结算', '正在结算行动。'];
}

function getGameView(room, playerId) {
  const game = room.game;
  if (!game) return null;
  const player = game.people[playerId];
  if (!player) throw new Error('你不在本局游戏中。');
  const [phase, phaseTitle, phaseDescription] = describePhase(game);
  const step = game.current;
  const role = ROLES[player.role];
  const camp = roleCamp(player);
  const canExplode = !game.winner && player.alive && player.role === 'whiteKing';
  const action = step && !Object.hasOwn(step.submitted, playerId) && actionable(room, step).some(actor => actor.id === playerId) ? decision(room, step, player) : null;
  return {
    phase, phaseTitle, phaseDescription, day: game.day,
    deadline: phase === 'night' ? action?.deadline ?? null : step?.deadline ?? null,
    players: people(room).map(person => ({
      ...seatRef(person), alive: game.winner || person.id === playerId ? person.alive : person.publicAlive,
      badge: room.settings.sheriff && game.sheriffId === person.id,
      ...(person.revealed || game.winner ? { role: ROLES[person.role].name } : {}),
      ...(game.winner ? { faction: FACTIONS[faction(person, game)], partnerId: person.partnerId } : {}),
    })),
    me: {
      role: role.name, roleId: player.role, description: role.text, faction: FACTIONS[faction(player, game)], camp: CAMPS[camp] ?? null,
      alive: player.alive, partnerId: player.partnerId, canExplode, intel: [...player.intel],
      allies: camp ? people(room).filter(other => other.id !== playerId && roleCamp(other) === camp).map(other => other.id) : [],
    },
    action, log: [...game.log], winner: game.winner,
    explodeTargets: canExplode ? people(room).filter(other => other.id !== playerId && other.publicAlive).map(seatRef) : [],
    speakerId: step && SPEECH.has(step.type) ? step.actor : null,
  };
}

module.exports = { startGame, getGameView, actGame, tickGame };
