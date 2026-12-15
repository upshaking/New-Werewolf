'use strict';

const home = document.querySelector('#home');
const room = document.querySelector('#room');
const roomContent = document.querySelector('#room-content');
const roomLinks = document.querySelector('#room-links');
const homeForm = document.querySelector('#entry-form');
const entryDialog = document.querySelector('#entry-dialog');
const roleDialog = document.querySelector('#role-dialog');
const nameInput = document.querySelector('#entry-name');
const codeInput = document.querySelector('#entry-code');
const entryError = document.querySelector('#entry-error');
const homeError = document.querySelector('#home-error');
const roomError = document.querySelector('#room-error');
const moderatorCue = document.querySelector('#moderator-cue');
const moderatorMessage = document.querySelector('#moderator-message');
const leaveButton = document.querySelector('#leave-room');
const entrySubmit = document.querySelector('#entry-submit');
const resumeButton = document.querySelector('#resume-room');
const sessionKey = 'werewolf.room.v1';
const inviteCode = new URLSearchParams(location.search).get('room')?.trim().toUpperCase();
const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
const roleIds = Object.keys(ROLES);
const entryModes = {
  create: { title: '创建房间', submit: '创建房间' },
  join: { title: '加入房间', submit: '加入房间' },
  solo: { title: '人机模式', submit: '开始对局' },
};
let mode = 'create';
let session = null;
let state = null;
let stateKey = '';
let clockOffset = 0;
let revision = 0;
let mutationPending = false;
let pollPending = false;
let pollFailures = 0;
let toastTimer = 0;
let cueTimer = 0;
let cueKey = '';
let coverRoleId = '';
let roleRevealed = false;

function escaped(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function setMode(nextMode) {
  const labels = entryModes[nextMode];
  if (!labels) return;
  mode = nextMode;
  const joining = mode === 'join';
  const solo = mode === 'solo';
  document.querySelector('#entry-title').textContent = labels.title;
  document.querySelector('#entry-name-label').textContent = solo ? '玩家昵称（可选）' : '玩家昵称';
  document.querySelector('#solo-settings').hidden = !solo;
  document.querySelector('#code-field').hidden = !joining;
  codeInput.required = joining;
  nameInput.required = !solo;
  entrySubmit.textContent = labels.submit;
  entryError.hidden = true;
}

function openEntry(nextMode) {
  setMode(nextMode);
  homeError.hidden = true;
  if (!entryDialog.open) entryDialog.showModal();
  nameInput.focus();
}

function faceMarkup(roleId) {
  const name = ROLES[roleId].name;
  return `<span class="role-face art-${roleId}" aria-hidden="true">${roleId === 'whiteKing' ? '' : `<span class="face-name">${name}</span>`}</span>`;
}

function shuffleCover() {
  const available = roleIds.filter((roleId) => roleId !== coverRoleId);
  coverRoleId = available[Math.floor(Math.random() * available.length)];
  const name = ROLES[coverRoleId].name;
  document.querySelector('#cover-deck').innerHTML = `<button class="featured-card" type="button" data-role="${coverRoleId}" aria-label="查看${name}介绍">${faceMarkup(coverRoleId)}</button>`;
}

function setupGallery() {
  document.querySelector('#gallery-grid').innerHTML = roleIds.map((roleId) => {
    const { name, camp } = ROLES[roleId];
    return `<button class="gallery-card" type="button" data-role="${roleId}" aria-label="查看${name}介绍">
      ${faceMarkup(roleId)}<span class="gallery-camp">${camp}</span></button>`;
  }).join('');
}

function openRole(roleId, personal) {
  if (!Object.hasOwn(ROLES, roleId)) return;
  const role = ROLES[roleId];
  const me = personal ? state?.game?.me : null;
  const isCouple = me?.faction === '情侣阵营';
  roleDialog.dataset.personal = String(personal);
  roleDialog.querySelector('#role-title').textContent = role.name;
  roleDialog.querySelector('#role-body').innerHTML = `<div class="role-dossier">
    <div class="dossier-art">${faceMarkup(roleId)}</div>
    <div class="dossier-copy"><p class="eyebrow">${escaped(isCouple ? me.faction : role.camp)}</p>
      <section><h3>角色技能</h3><p>${role.skill}</p></section>
      <section><h3>获胜条件</h3><p>${isCouple ? COUPLE_WIN : role.win}</p></section>
      ${!personal && roleId !== 'cupid' ? `<p class="note">与不同阵营的玩家成为情侣时，改按情侣阵营判定胜负。</p>` : ''}
    </div>
  </div>`;
  if (!roleDialog.open) roleDialog.showModal();
}

function revealRole() {
  const card = document.querySelector('#my-dealt-card');
  if (!card || roleRevealed) return;
  roleRevealed = true;
  card.classList.add('revealed');
  card.querySelector('[data-reveal]').hidden = true;
  document.querySelector('#my-role-copy').hidden = false;
  document.querySelector('#my-role-intel').hidden = false;
  const readyButton = document.querySelector('[data-deal-ready]');
  if (readyButton) readyButton.disabled = false;
  card.querySelector('[data-personal-role]').focus({ preventScroll: true });
}

function getStoredSession(storage) {
  try { return JSON.parse(storage.getItem(sessionKey)); }
  catch { return null; }
}

function remember(nextSession) {
  session = nextSession;
  resumeButton.hidden = false;
  const serialized = JSON.stringify(nextSession);
  try {
    sessionStorage.setItem(sessionKey, serialized);
    localStorage.setItem(sessionKey, serialized);
  } catch { /* The game still works when storage is unavailable. */ }
}

function forget() {
  const lostSession = session;
  session = null;
  resumeButton.hidden = true;
  try {
    sessionStorage.removeItem(sessionKey);
    if (getStoredSession(localStorage)?.token === lostSession?.token) localStorage.removeItem(sessionKey);
  } catch { /* Storage may be unavailable. */ }
}

function updateUrl(code) {
  const url = new URL(location.href);
  if (code) url.searchParams.set('room', code);
  else url.searchParams.delete('room');
  history.replaceState(null, '', url);
}

async function request(path, { body, token } = {}) {
  const options = { cache: 'no-store', headers: {}, signal: AbortSignal.timeout(12000) };
  if (token) options.headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) {
    options.method = 'POST';
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  let response;
  try { response = await fetch(path, options); }
  catch { throw new Error('暂时无法连接游戏服务器，请稍后重试。'); }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || '暂时无法连接游戏服务器。');
    error.status = response.status;
    throw error;
  }
  return data;
}

function roomEndpoint(suffix = '') {
  return `/api/rooms/${encodeURIComponent(session.code)}${suffix}`;
}

function report(message) {
  if (room.hidden) {
    const notice = entryDialog.open ? entryError : homeError;
    notice.textContent = message;
    notice.hidden = false;
    return;
  }
  roomError.textContent = message;
  roomError.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { roomError.hidden = true; }, 4200);
}

function showHome() {
  revision += 1;
  state = null;
  stateKey = '';
  roleRevealed = false;
  cueKey = '';
  clearTimeout(cueTimer);
  moderatorCue.dataset.visible = 'false';
  moderatorMessage.textContent = '';
  if (roleDialog.open && roleDialog.dataset.personal === 'true') roleDialog.close();
  roomContent.innerHTML = '';
  roomError.hidden = true;
  room.hidden = true;
  roomLinks.hidden = true;
  leaveButton.hidden = true;
  home.hidden = false;
  homeError.hidden = true;
  resumeButton.hidden = !session;
  updateUrl(null);
  roomScroll();
}

function roomScroll() { window.scrollTo(0, 0); }

function showModeratorCue(view) {
  const announcement = view.game?.announcement;
  const key = announcement && `${view.code}:${view.round}:${announcement.id}`;
  if (!announcement || key === cueKey) return;
  const remaining = Number(announcement.until) - Date.now() - clockOffset;
  if (!(remaining > 0)) return;
  const duration = Math.max(1200, Math.min(remaining, 5000));
  cueKey = key;
  clearTimeout(cueTimer);
  moderatorMessage.textContent = announcement.text;
  moderatorCue.dataset.visible = 'true';
  cueTimer = setTimeout(() => { moderatorCue.dataset.visible = 'false'; }, duration);
}

function displayState(next) {
  if (next.serverTime) clockOffset = next.serverTime - Date.now();
  const { serverTime, ...content } = next;
  const nextKey = JSON.stringify(content);
  if (nextKey !== stateKey) {
    const initial = room.hidden;
    const savedControls = captureControls();
    const oldTurn = turnKey(state?.game?.action);
    const oldRail = roomContent.querySelector('.seat-rail-list');
    const railOffset = oldRail?.scrollTop ?? 0;
    const newDeal = !!content.game && (!state?.game || state.code !== content.code || state.round !== content.round);
    const gainedCard = content.game?.me.cardNumber && (newDeal || state?.game?.me.cardNumber !== content.game.me.cardNumber);
    const changedPhase = phaseKey(state?.game) !== phaseKey(content.game);
    const changedFaction = state?.game?.me.faction !== content.game?.me.faction;
    if (newDeal) {
      roleRevealed = false;
      if (roleDialog.open && roleDialog.dataset.personal === 'true') roleDialog.close();
    }
    stateKey = nextKey;
    state = content;
    home.hidden = true;
    room.hidden = false;
    roomLinks.hidden = false;
    leaveButton.hidden = false;
    leaveButton.textContent = content.game ? '返回首页' : '离开房间';
    roomContent.innerHTML = roomMarkup(content);
    const rail = roomContent.querySelector('.seat-rail-list');
    if (rail) rail.scrollTop = railOffset;
    if (!newDeal) restoreControls(savedControls, oldTurn === turnKey(content.game?.action));
    if (gainedCard) document.querySelector('#my-dealt-card')?.classList.add('deal-in');
    if (newDeal) roomContent.querySelector('.deal-board')?.classList.add('deal-board-in');
    if (changedPhase) roomContent.querySelector('.stage')?.classList.add('phase-in');
    if (changedFaction && content.game && roleDialog.open && roleDialog.dataset.personal === 'true') {
      openRole(content.game.me.roleId, true);
    }
    if (initial) roomScroll();
  }
  showModeratorCue(content);
  updateClock();
}

function phaseKey(game) {
  return game ? `${game.day}:${game.phase}:${game.phaseTitle}:${game.action?.id ?? ''}:${game.speakerId ?? ''}` : '';
}

function turnKey(action) {
  return action ? `${action.id ?? ''}:${action.type}:${action.deadline}` : '';
}

function captureControls() {
  const active = document.activeElement;
  return {
    details: [...roomContent.querySelectorAll('details[id]')].filter((node) => node.open).map((node) => node.id),
    controls: [...roomContent.querySelectorAll('form[id] input, form[id] select, form[id] textarea')].map((node) => ({
      form: node.form.id,
      name: node.name,
      id: node.id,
      value: node.value,
      checked: node.checked,
      checkable: node.type === 'radio' || node.type === 'checkbox',
      focused: node === active,
    })),
  };
}

function restoreControls(snapshot, sameTurn) {
  for (const id of snapshot.details) {
    const node = document.getElementById(id);
    if (node) node.open = true;
  }
  for (const entry of snapshot.controls) {
    if (entry.form === 'action-form' && !sameTurn) continue;
    const form = document.getElementById(entry.form);
    if (!form) continue;
    const node = [...form.elements].find((element) => element.name === entry.name
      && (entry.checkable ? element.value === entry.value : element.id === entry.id));
    if (!node) continue;
    if (entry.checkable) node.checked = entry.checked;
    else if (entry.form !== 'settings-form' || entry.focused) node.value = entry.value;
    if (entry.focused) node.focus({ preventScroll: true });
  }
}

function playerLabel(player) { return player ? `${player.seat} 号 ${player.name}` : ''; }

function seatMarkup(players, { selfId, hostId, speakerId, winners = [], lobby = false, bots = [] }) {
  const list = lobby ? Array.from({ length: 13 }, (_, index) => players.find((person) => person.seat === index + 1)) : [...players].sort((left, right) => left.seat - right.seat);
  return `<ol class="seat-rail-list" tabindex="0" aria-label="按座位号排列的玩家">${list.map((player, index) => {
    if (!player) return `<li class="seat empty"><span class="seat-number">${index + 1}</span><strong>空位</strong></li>`;
    const mine = player.id === selfId;
    const speaking = player.id === speakerId;
    const status = [mine ? '你' : '', player.bot || bots.includes(player.id) ? '人机' : '', player.id === hostId && lobby ? '房主' : '', player.badge ? '警长' : '',
      speaking ? '发言中' : '', player.alive === false ? '已出局' : '', winners.includes(player.id) ? '获胜' : ''].filter(Boolean);
    if (player.role) status.push(player.role);
    if (player.faction) status.push(player.faction);
    return `<li class="seat${mine ? ' mine' : ''}${speaking ? ' speaker' : ''}${player.alive === false ? ' out' : ''}">
      <span class="seat-number">${escaped(player.seat)}</span>
      <div><strong>${escaped(player.name)}</strong>${status.length ? `<p>${escaped(status.join(' · '))}</p>` : ''}</div>
    </li>`;
  }).join('')}</ol>`;
}

function seatRailMarkup(players, options) {
  return `<aside class="panel seat-rail" aria-label="玩家状态">
    <div class="panel-heading"><h2>玩家席位</h2></div>${seatMarkup(players, options)}
  </aside>`;
}

function lobbyMarkup(view) {
  const host = view.selfId === view.hostId;
  const settings = view.settings;
  const ready = view.players.length === 13;
  return `<div class="table-layout">
    <div class="lobby-main"><section class="panel">
      <div class="panel-heading"><h2>集结玩家</h2><span class="quiet">${view.players.length} / 13</span></div>
      <div class="inline-actions">${host
        ? `<button class="button primary" type="button" data-room-action="start"${ready ? '' : ' disabled'}>开始游戏</button>`
        : '<span class="quiet">等待房主开始游戏</span>'}</div>
      ${ready ? '' : '<p class="note">复制邀请链接发给朋友，集齐 13 位玩家即可开局。</p>'}
    </section>
    <section class="panel">
      <div class="panel-heading"><h2>对局设置</h2></div>
      ${host ? `<form id="settings-form" class="settings-form">
        <label class="field">警长竞选<select name="sheriff"><option value="off"${settings.sheriff ? '' : ' selected'}>关闭</option><option value="on"${settings.sheriff ? ' selected' : ''}>开启</option></select></label>
        <label class="field">行动时限（秒）<input type="number" name="turnSeconds" min="5" max="180" value="${escaped(settings.turnSeconds)}" required></label>
        <label class="field">发言时限（秒）<input type="number" name="speechSeconds" min="5" max="300" value="${escaped(settings.speechSeconds)}" required></label>
        <button type="submit" class="button">保存设置</button>
      </form>` : `<dl class="room-settings-view">
        <div class="room-setting"><dt class="quiet">警长竞选</dt><dd>${settings.sheriff ? '开启' : '关闭'}</dd></div>
        <div class="room-setting"><dt class="quiet">行动时限</dt><dd>${escaped(settings.turnSeconds)} 秒</dd></div>
        <div class="room-setting"><dt class="quiet">发言时限</dt><dd>${escaped(settings.speechSeconds)} 秒</dd></div>
      </dl>`}
    </section></div>
    ${seatRailMarkup(view.players, { ...view, lobby: true })}
  </div>`;
}

function choicesMarkup(options, { name = 'target', multiple = false, legend = '', seat = false } = {}) {
  if (!options?.length) return '';
  return `<fieldset class="choices">${legend ? `<legend>${escaped(legend)}</legend>` : ''}
    ${options.map((option) => `<label class="choice"><input type="${multiple ? 'checkbox' : 'radio'}" name="${name}" value="${escaped(option.id ?? option.value)}"><span>${escaped(seat ? playerLabel(option) : option.label)}</span></label>`).join('')}
  </fieldset>`;
}

function actionMarkup(action) {
  const isSpeech = action.type === 'speak';
  const isWitch = action.type === 'witch';
  const canChoose = Boolean(action.targets?.length || action.options?.length || action.healTargets?.length || action.poisonTargets?.length);
  const options = action.options?.filter((option) => !action.canPass || option.value !== 'pass');
  return `<form class="action-form" id="action-form">
    <h3>${escaped(action.title)}</h3>
    ${action.description ? `<p class="action-description">${escaped(action.description)}</p>` : ''}
    ${isSpeech ? '<label class="field">发言内容<textarea class="speech-input" name="speech" maxlength="280" placeholder="输入发言内容"></textarea></label>' : ''}
    ${isWitch ? `${choicesMarkup(action.healTargets, { name: 'heal', legend: '解药', seat: true })}${choicesMarkup(action.poisonTargets, { name: 'poison', legend: '毒药', seat: true })}` : ''}
    ${choicesMarkup(options, { name: 'choice' })}
    ${choicesMarkup(action.targets, { multiple: action.max > 1, seat: true })}
    <div class="inline-actions">
      ${isSpeech ? '<button type="submit" class="button primary" value="say">发送</button><button type="submit" class="button" value="step">结束发言</button>' : ''}
      ${!isSpeech && (canChoose || !action.canPass) ? '<button type="submit" class="button primary" value="step">确认</button>' : ''}
      ${!isSpeech && action.canPass ? '<button type="submit" class="button" value="pass">跳过</button>' : ''}
    </div>
  </form>`;
}

function stageMarkup(game, host, solo) {
  if (game.winner) {
    return `<section class="panel stage"><div class="stage-heading"><div><p class="eyebrow">对局结束</p><h2 class="winner">${escaped(game.winner.title)}</h2></div></div>
      <p class="stage-description">${escaped(game.winner.description)}</p>
      ${host ? `<div class="inline-actions"><button class="button primary" type="button" data-room-action="reset">${solo ? '再玩一局' : '返回房间大厅'}</button></div>` : '<p class="note">等待房主返回房间大厅。</p>'}
    </section>`;
  }
  const deadline = game.action?.deadline ?? game.deadline;
  const speaker = game.players.find((person) => person.id === game.speakerId);
  return `<section class="panel stage">
    <div class="stage-heading"><div><p class="eyebrow">${game.phase === 'night' ? '夜间行动' : `第 ${escaped(game.day)} 天`}</p><h2>${escaped(game.phaseTitle)}</h2></div>
      ${deadline ? `<time class="timer" data-deadline="${escaped(deadline)}" aria-label="剩余时间"></time>` : ''}
    </div>
    <p class="stage-description">${escaped(game.phaseDescription)}</p>
    ${speaker && !game.action ? `<p class="note">${escaped(playerLabel(speaker))} 正在发言</p>` : ''}
    ${game.action ? actionMarkup(game.action) : ''}
    ${game.me.canExplode ? `<details class="explode-panel" id="explode-details"><summary>白狼王自爆</summary>
      <form class="action-form" id="explode-form"><p class="action-description">选择一名玩家，与其同时出局。</p>
      ${choicesMarkup(game.explodeTargets, { seat: true })}<div class="inline-actions"><button class="button danger" type="submit">确认自爆</button></div></form>
    </details>` : ''}
  </section>`;
}

function dealMarkup(game) {
  const { available, drawnCount, readyCount, stage, total } = game.deal;
  const drawing = stage === 'draw';
  const action = game.action;
  const canDraw = action?.type === 'draw';
  const picked = new Map(available.map((card) => [card.seat, card]));
  const deadline = action?.deadline ?? game.deadline;
  return `<section class="panel stage deal-stage">
    <div class="stage-heading"><div><p class="eyebrow">开局发牌</p><h2>${drawing ? '抽取身份牌' : '翻开身份牌'}</h2></div>
      ${deadline ? `<time class="timer" data-deadline="${escaped(deadline)}" aria-label="剩余时间"></time>` : ''}
    </div>
    <p class="stage-description">${drawing
      ? canDraw ? '点击一张编号牌。每张牌只能被一名玩家抽取。' : '已领取身份牌，等待其他玩家选牌。'
      : '查看自己的身份并确认。所有玩家准备好后进入首夜。'}</p>
    <div class="deal-progress"><progress aria-label="${drawing ? '已抽牌人数' : '已确认人数'}" value="${escaped(drawing ? drawnCount : readyCount)}" max="${escaped(total)}"></progress>
      <span>${escaped(drawing ? drawnCount : readyCount)} / ${escaped(total)} ${drawing ? '已抽牌' : '已确认'}</span></div>
    ${drawing ? `<ol class="deal-board" aria-label="编号身份牌">${Array.from({ length: total }, (_, index) => {
      const number = index + 1;
      const card = picked.get(number);
      const mine = game.me.cardNumber === number;
      const label = mine ? '已领取' : card ? '可抽取' : '已抽取';
      return `<li style="--card-index:${index}"><button type="button" class="deck-card${mine ? ' picked' : ''}${card ? '' : ' taken'}"
        ${canDraw && card ? `data-draw-card="${escaped(card.id)}"` : 'disabled'} aria-label="${number} 号牌，${label}">
        <span class="deck-card-number">${number}</span><span class="deck-card-status">${mine ? '我的牌' : card ? '抽牌' : '已抽'}</span>
      </button></li>`;
    }).join('')}</ol>` : ''}
  </section>`;
}

function roleMarkup(game) {
  if (!game.me.roleId) return '';
  const me = game.me;
  const partner = game.players.find((player) => player.id === me.partnerId);
  const allies = me.allies.map((id) => playerLabel(game.players.find((player) => player.id === id))).filter(Boolean);
  return `<section class="panel role">
    <div class="panel-heading"><h2>我的身份牌</h2>${me.cardNumber ? `<span class="quiet">${escaped(me.cardNumber)} 号牌</span>` : ''}</div>
    <div class="role-content">
      <div id="my-dealt-card" class="dealt-card${roleRevealed ? ' revealed' : ''}">
        <div class="dealt-flip" aria-hidden="true"><span class="dealer-back"><span class="emblem"></span></span>${faceMarkup(me.roleId)}</div>
        <button class="identity-badge" type="button" data-personal-role>身份介绍</button>
        <button class="dealt-reveal" type="button" data-reveal${roleRevealed ? ' hidden' : ''}>翻开身份牌</button>
      </div>
      <div class="role-info" id="my-role-copy"${roleRevealed ? '' : ' hidden'}><h3>${escaped(me.role)}</h3>
        <p class="eyebrow">${escaped([me.camp, me.faction].filter(Boolean).join(' · '))}</p>
        <p class="role-description">${escaped(me.description)}</p>
        ${me.alive ? '' : '<p class="role-meta out-label">你已出局</p>'}
        ${partner ? `<p class="role-meta">伴侣 ${escaped(playerLabel(partner))}</p>` : ''}
        ${allies.length ? `<p class="role-meta">同营 ${escaped(allies.join('、'))}</p>` : ''}
      </div>
    </div>
    <div id="my-role-intel"${roleRevealed ? '' : ' hidden'}>${me.intel?.length ? `<p class="note">仅你可见的情报</p>${eventList(me.intel)}` : ''}</div>
    ${game.action?.type === 'ready' ? `<div class="inline-actions"><button class="button primary" type="button" data-deal-ready${roleRevealed ? '' : ' disabled'}>确认已查看</button></div>` : ''}
  </section>`;
}

function eventList(events) {
  return events.length ? `<ol class="event-log">${[...events].reverse().map((event) => `<li><span class="event-day">${event.day ? `第 ${escaped(event.day)} 天` : '本局'}</span><span>${escaped(event.text)}</span></li>`).join('')}</ol>` : '<p class="quiet">暂无记录</p>';
}

function playingMarkup(view) {
  const game = view.game;
  const bots = view.players.filter((player) => player.bot).map((player) => player.id);
  const dealing = game.phase === 'deal';
  return `<div class="table-layout">
    <div class="playing-layout${dealing ? ' dealing' : ''}${game.me.roleId ? '' : ' needs-card'}">
    ${dealing ? dealMarkup(game) : stageMarkup(game, view.hostId === view.selfId, view.mode === 'solo')}
    ${roleMarkup(game)}
    ${dealing ? '' : `<section class="panel play-log"><div class="panel-heading"><h2>公开记录</h2></div>${eventList(game.log)}</section>`}
    </div>
    ${seatRailMarkup(game.players, { selfId: view.selfId, speakerId: game.speakerId, winners: game.winner?.playerIds, bots })}
  </div>`;
}

function roomMarkup(view) {
  const solo = view.mode === 'solo';
  return `<div class="room-heading">
    <div><p class="eyebrow">${solo ? '人机模式' : '多人房间'}</p><h1>${view.game ? '对局桌面' : '房间大厅'}</h1></div>
    <aside>${solo
      ? (view.game?.winner ? '' : '<button class="button" type="button" data-room-action="reset">重新开局</button>')
      : `<span class="room-code">${escaped(view.code)}</span><button class="button" type="button" data-room-action="copy">复制邀请链接</button>`}</aside>
  </div>${view.game ? playingMarkup(view) : lobbyMarkup(view)}`;
}

function updateClock() {
  const now = Date.now() + clockOffset;
  for (const clock of roomContent.querySelectorAll('[data-deadline]')) {
    const seconds = Math.max(0, Math.ceil((Number(clock.dataset.deadline) - now) / 1000));
    const formatted = [Math.floor(seconds / 60), seconds % 60].map((value) => String(value).padStart(2, '0')).join(':');
    if (clock.textContent !== formatted) clock.textContent = formatted;
  }
}

async function connect(nextSession) {
  const next = await request(`/api/rooms/${encodeURIComponent(nextSession.code)}`, { token: nextSession.token });
  remember(nextSession);
  const self = next.players.find((player) => player.id === next.selfId);
  if (self) nameInput.value = self.name;
  updateUrl(nextSession.code);
  if (entryDialog.open) entryDialog.close();
  displayState(next);
}

async function poll() {
  if (!session || room.hidden || pollPending || mutationPending) return;
  const currentRevision = revision;
  pollPending = true;
  try {
    const next = await request(roomEndpoint(), { token: session.token });
    if (revision !== currentRevision) return;
    pollFailures = 0;
    displayState(next);
  } catch (error) {
    if (revision !== currentRevision) return;
    if (error.status === 401 || error.status === 404) {
      forget();
      showHome();
      report('房间或座位已失效，请重新加入。');
    } else if (++pollFailures === 2) {
      report('暂时失去连接，正在重试。');
    }
  } finally {
    pollPending = false;
  }
}

async function mutate(suffix, body, button) {
  if (!session || mutationPending) return;
  const currentRevision = ++revision;
  mutationPending = true;
  if (button) button.disabled = true;
  try {
    const next = await request(roomEndpoint(suffix), { body, token: session.token });
    if (revision !== currentRevision) return;
    if (suffix === '/leave') {
      forget();
      showHome();
      return;
    }
    roomError.hidden = true;
    if (body.kind === 'say') {
      const speech = roomContent.querySelector('[name="speech"]');
      if (speech) speech.value = '';
    }
    displayState(next);
    if (suffix === '/settings') report('对局设置已保存。');
  } catch (error) {
    if (revision === currentRevision) report(error.message);
  } finally {
    if (button) button.disabled = false;
    mutationPending = false;
  }
}

function submitAction(form, button) {
  const action = state.game.action;
  const values = new FormData(form);
  const body = { kind: button?.value === 'say' ? 'say' : 'step', round: state.round, turnId: action.id };
  if (button?.value === 'pass') body.pass = true;
  else if (body.kind === 'say') {
    body.text = values.get('speech')?.trim();
    if (!body.text) { report('请先输入发言内容。'); return; }
  } else if (action.type === 'speak' && values.get('speech')?.trim()) {
    body.text = values.get('speech').trim();
  } else if (action.type === 'witch') {
    const heal = values.get('heal');
    const poison = values.get('poison');
    if (!heal && !poison) { report('请选用一种药，或跳过。'); return; }
    body.choice = heal ? 'heal' : 'poison';
    body.target = heal ?? poison;
  } else {
    const targets = values.getAll('target');
    const choice = values.get('choice');
    if (action.max > 1) {
      if (targets.length < (action.min ?? 1) || targets.length > action.max) {
        report(`请选择 ${action.min === action.max ? action.max : `${action.min ?? 1} 至 ${action.max}`} 名玩家。`);
        return;
      }
      body.targets = targets;
    } else if (targets.length) body.target = targets[0];
    else if (choice) body.choice = choice;
    else if (action.targets?.length || action.options?.length) { report('请选择一项再确认。'); return; }
  }
  void mutate('/action', body, button);
}

async function copyInvitation() {
  const link = new URL(state?.inviteOrigin ?? location.origin);
  link.searchParams.set('room', session.code);
  try {
    await navigator.clipboard.writeText(link.href);
    report('邀请链接已复制。');
  } catch {
    window.prompt('复制此邀请链接', link.href);
  }
}

function pressFeedback(event) {
  if (motionPreference.matches) return;
  const button = event.target.closest('.button, .menu-button, .menu-primary, .identity-badge, .icon-button, .deck-card');
  if (!button || button.disabled) return;
  const bounds = button.getBoundingClientRect();
  const ripple = Object.assign(document.createElement('span'), { className: 'press-ripple' });
  ripple.setAttribute('aria-hidden', 'true');
  ripple.style.left = `${event.detail ? event.clientX - bounds.left : bounds.width / 2}px`;
  ripple.style.top = `${event.detail ? event.clientY - bounds.top : bounds.height / 2}px`;
  ripple.addEventListener('animationend', () => ripple.remove(), { once: true });
  button.append(ripple);
}

async function resumeRoom() {
  if (!session || resumeButton.disabled) return;
  resumeButton.disabled = true;
  try { await connect(session); }
  catch (error) {
    if (error.status === 401 || error.status === 404) forget();
    if (inviteCode && !session) openEntry('join');
    report(error.message);
  } finally { resumeButton.disabled = false; }
}

document.addEventListener('click', (event) => {
  pressFeedback(event);
  const modeButton = event.target.closest('[data-entry]');
  if (modeButton) openEntry(modeButton.dataset.entry);
  const dialogButton = event.target.closest('[data-open]');
  const dialog = dialogButton && document.getElementById(dialogButton.dataset.open);
  if (dialog && !dialog.open) dialog.showModal();
  const roleButton = event.target.closest('[data-role]');
  if (roleButton) openRole(roleButton.dataset.role, false);
  if (event.target.closest('[data-personal-role]')) {
    revealRole();
    openRole(state.game.me.roleId, true);
  }
  if (event.target.closest('[data-reveal]')) revealRole();
  const drawButton = event.target.closest('[data-draw-card]');
  const readyButton = event.target.closest('[data-deal-ready]');
  const action = state?.game?.action;
  if (drawButton && action?.type === 'draw') {
    void mutate('/action', { kind: 'step', round: state.round, turnId: action.id, target: drawButton.dataset.drawCard }, drawButton);
  }
  if (readyButton && !readyButton.disabled && roleRevealed && action?.type === 'ready') {
    void mutate('/action', { kind: 'step', round: state.round, turnId: action.id, choice: 'ready' }, readyButton);
  }
  const roomButton = event.target.closest('[data-room-action]');
  if (!roomButton) return;
  switch (roomButton.dataset.roomAction) {
    case 'copy': void copyInvitation(); break;
    case 'start': void mutate('/start', {}, roomButton); break;
    case 'reset':
      if (state.mode === 'solo' && !state.game.winner && !window.confirm('结束本局并重新发牌？')) break;
      void mutate('/reset', {}, roomButton);
      break;
  }
});

homeForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (entrySubmit.disabled) return;
  const solo = mode === 'solo';
  const playerName = nameInput.value.trim() || (solo ? '玩家' : '');
  const code = codeInput.value.trim().toUpperCase();
  if (!playerName || (mode === 'join' && !code)) { report('请填写昵称和所需的房间码。'); return; }
  entrySubmit.disabled = true;
  entryError.hidden = true;
  try {
    if (mode === 'join' && session?.code === code) {
      try { await connect(session); return; }
      catch (error) { if (error.status !== 401 && error.status !== 404) throw error; forget(); }
    }
    const endpoint = mode === 'join' ? `/api/rooms/${encodeURIComponent(code)}/join` : solo ? '/api/solo' : '/api/rooms';
    const body = mode === 'join' ? { name: playerName } : { name: playerName, sheriff: solo && homeForm.elements.soloSheriff.checked, turnSeconds: 45, speechSeconds: 60 };
    const nextSession = await request(endpoint, { body });
    remember(nextSession);
    await connect(nextSession);
  } catch (error) {
    report(error.message);
  } finally {
    entrySubmit.disabled = false;
  }
});

roomContent.addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.target;
  if (form.id === 'action-form') submitAction(form, event.submitter);
  if (form.id === 'explode-form') {
    const target = new FormData(form).get('target');
    if (state.game.explodeTargets.length && !target) { report('请选择一名玩家。'); return; }
    if (window.confirm('确认自爆？你将立即出局。')) void mutate('/action', { kind: 'explode', round: state.round, target }, event.submitter);
  }
  if (form.id === 'settings-form') {
    const values = new FormData(form);
    const body = { sheriff: values.get('sheriff') === 'on', turnSeconds: Number(values.get('turnSeconds')), speechSeconds: Number(values.get('speechSeconds')) };
    void mutate('/settings', body, event.submitter);
  }
});

roomContent.addEventListener('change', (event) => {
  const input = event.target;
  if (input.name !== 'heal' && input.name !== 'poison') return;
  const other = input.name === 'heal' ? 'poison' : 'heal';
  for (const choice of input.form.querySelectorAll(`[name="${other}"]`)) choice.checked = false;
});

leaveButton.addEventListener('click', () => {
  if (!state?.game && session) {
    if (window.confirm('离开大厅会释放你的座位。确认离开？')) void mutate('/leave', {}, leaveButton);
    return;
  }
  showHome();
});

resumeButton.addEventListener('click', () => { void resumeRoom(); });
document.querySelector('#reshuffle').addEventListener('click', shuffleCover);
shuffleCover();
setupGallery();

const tabSession = getStoredSession(sessionStorage);
const priorSession = inviteCode ? (tabSession?.code === inviteCode ? tabSession : null) : tabSession ?? getStoredSession(localStorage);
if (priorSession?.code && priorSession?.token) {
  session = priorSession;
  resumeButton.hidden = false;
}
if (inviteCode) {
  codeInput.value = inviteCode;
  if (session) void resumeRoom();
  else openEntry('join');
}

setInterval(poll, 900);
setInterval(updateClock, 250);
