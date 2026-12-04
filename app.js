const app = document.querySelector('#app');
const isController = location.pathname === '/play';
const letters = ['A', 'B', 'C', 'D'];
const categoryMeta = [
  { name: 'Blandet', icon: '🎲', note: 'Litt av alt' },
  { name: 'Norge', icon: '🇳🇴', note: 'Litt nærmere hjemme' },
  { name: 'Natur', icon: '🌿', note: 'Dyr, jord og rom' },
  { name: 'Mat og drikke', icon: '🍋', note: 'For sultne hoder' },
  { name: 'Kultur og spill', icon: '🕹️', note: 'Fra bøker til piksler' }
];
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
let state = null;
let info = null;
let version = -1;
let category = 'Blandet';
let selectedMode = 'quiz';
let roundCount = 8;
let playerId = localStorage.getItem('sofaspill-player') || '';
let playerToken = localStorage.getItem('sofaspill-token') || '';
let joining = false;
let polling = false;
let privateLoading = false;
let privateVersion = -1;
let secretWord = null;

function setState(next) {
  if (state && (state.round !== next.round || state.phase !== next.phase || state.mode !== next.mode)) { secretWord = null; privateVersion = -1; }
  state = next; version = next.version;
}

async function getState() {
  const response = await fetch('/api/state', { cache: 'no-store' });
  if (!response.ok) throw new Error('Kunne ikke hente spillstatus.');
  return response.json();
}
async function post(url, payload = {}) {
  const body = payload.playerId ? { ...payload, playerToken } : payload;
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Handlingen kunne ikke utføres.');
  if (data.state) setState(data.state);
  else if (data.phase) setState(data);
  if (isController) renderController(); else renderTv();
  return data;
}
function toast(message) {
  document.querySelector('.toast')?.remove();
  const el = document.createElement('div'); el.className = 'toast'; el.textContent = message; document.body.append(el);
  setTimeout(() => el.remove(), 2600);
}
function header(status) {
  return `<header class="topbar"><div class="brand"><span class="brand-mark">✳</span><span>SOFASPILL</span><span>SPILL SAMMEN</span></div><div class="top-status"><i class="pulse"></i>${status}</div></header>`;
}
function footer() {
  return `<footer class="footnote"><span>Én skjerm · Alle med</span><span>Mobilene er kontrollerne</span><span>Lag gode minner ✳</span></footer>`;
}
function playerChips() {
  if (!state.players.length) return '<div class="empty-hint">Ingen har kommet inn ennå. Skann koden for å bli med.</div>';
  return `<div class="player-strip">${state.players.map(p => `<span class="player-chip"><span class="emoji">${p.emoji}</span>${escapeHtml(p.name)}</span>`).join('')}</div>`;
}
function drawQr() {
  const canvas = document.querySelector('#joinQr');
  if (!canvas) return;
  const host = location.hostname && !['localhost', '127.0.0.1', '::1'].includes(location.hostname) ? location.hostname : (info?.addresses?.[0] || location.hostname || '127.0.0.1');
  const port = info?.port || location.port || 4173;
  const link = `http://${host}:${port}/play?room=${state.roomCode}`;
  if (typeof window.qrcode === 'function') {
    try {
      const qr = qrcode(0, 'M'); qr.addData(link); qr.make();
      const count = qr.getModuleCount(); const context = canvas.getContext('2d');
      context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
      const cell = Math.floor(canvas.width / count); const offset = Math.floor((canvas.width - cell * count) / 2);
      context.fillStyle = '#24172e';
      for (let row = 0; row < count; row++) for (let col = 0; col < count; col++) if (qr.isDark(row, col)) context.fillRect(offset + col * cell, offset + row * cell, cell, cell);
    } catch {
      canvas.replaceWith(Object.assign(document.createElement('div'), { className: 'qr-fallback', textContent: 'Bruk koden under' }));
    }
  } else {
    const fallback = document.createElement('div'); fallback.className = 'qr-fallback'; fallback.textContent = 'Bruk koden under'; canvas.replaceWith(fallback);
  }
}
function joinCard() {
  return `<aside class="panel join-card"><div class="qr-frame"><canvas id="joinQr" width="164" height="164" aria-label="QR-kode for å bli med"></canvas></div><h3>Skann for å bli med</h3><p>Mobilene blir spillkontrollere.<br>Alle på samme trådløse nett.</p><div class="room-code">${state.roomCode}</div><div class="room-label">Romkode</div></aside>`;
}
function renderLobby() {
  const categories = categoryMeta.map(item => `<button class="category-card ${category === item.name ? 'selected' : ''}" data-category="${escapeHtml(item.name)}"><span class="category-icon">${item.icon}</span><span class="category-name">${escapeHtml(item.name)}</span></button>`).join('');
  return `<section class="home-grid"><div class="panel welcome-panel"><div><div class="eyebrow">Spillkveld · Runde null</div><h2>Gjør dere klare.</h2><p>Velg hvordan dere vil spille, samle gjengen og se hvem som stikker av med seieren. Ta en quizduell eller tegn dere gjennom en runde Tegn og gjett.</p></div><div><div class="section-line"><div><h3>På laget akkurat nå</h3><p>${state.players.length ? `${state.players.length} ${state.players.length === 1 ? 'spiller' : 'spillere'} er klare` : 'Vent på at gjengen kommer inn'}</p></div></div>${playerChips()}</div></div>${joinCard()}</section>
  <div class="section-line"><div><h3>Velg spillmodus</h3><p>Flere minispill kommer til samme stue.</p></div></div><div class="mode-grid"><button class="mode-card ${selectedMode === 'quiz' ? 'selected' : ''}" data-mode="quiz"><span class="mode-icon">🧠</span><span><strong>Quizduell</strong><small>Velg svar på mobilen · 5 kategorier</small></span><span class="mode-arrow">→</span></button><button class="mode-card ${selectedMode === 'draw' ? 'selected' : ''}" data-mode="draw"><span class="mode-icon">✏️</span><span><strong>Tegn og gjett</strong><small>Én tegner · resten gjetter på mobilen</small></span><span class="mode-arrow">→</span></button></div>
  ${selectedMode === 'quiz' ? `<div class="section-line"><div><h3>Velg quizkategori</h3><p>Spørsmålene blandes for en ny runde hver gang.</p></div></div><div class="category-grid">${categories}</div>` : '<div class="mode-note">Hver runde får en ny tegner. Raskeste riktige gjettere får flest poeng, og tegneren får poeng når noen finner ordet.</div>'}
  <div class="controls-row"><div><div class="settings-row">${[5, 8, 10].map(n => `<button class="pill-button ${roundCount === n ? 'selected' : ''}" data-round-count="${n}">${n} runder</button>`).join('')}</div><div class="fine-print" style="margin-top:9px">${selectedMode === 'quiz' ? 'Riktig svar gir 100 poeng. Alle svarer samtidig.' : 'Tegneren får ordet privat på mobilen. Tegningene vises på TV-en.'}</div></div><button id="startGame" class="primary-button" ${state.players.length && (selectedMode !== 'draw' || state.players.length > 1) ? '' : 'disabled'}>Start spillkvelden <span aria-hidden="true">→</span></button></div>`;
}
function renderQuestion() {
  if (state.mode === 'draw') return renderDrawing();
  const q = state.question;
  const pct = Math.round((state.round - 1) / Math.max(state.totalRounds, 1) * 100);
  const isReveal = state.phase === 'reveal';
  return `<section class="tv-question-layout"><div class="panel question-main"><div class="round-label"><span>Runde ${state.round} av ${state.totalRounds}</span><span>·</span><span>${escapeHtml(state.category)}</span></div><div class="round-progress"><span style="width:${pct}%"></span></div>${isReveal ? '<p class="reveal-caption">Fasiten er inne</p>' : ''}<h1 class="question-text">${escapeHtml(q.text)}</h1><div class="answer-grid">${q.options.map((option, i) => `<div class="answer-card ${isReveal ? (i === q.correctIndex ? 'correct' : 'wrong') : ''}"><span class="letter">${letters[i]}</span><span>${escapeHtml(option)}</span></div>`).join('')}</div>${isReveal ? `<div class="fact-box"><strong>Visste du?</strong> ${escapeHtml(q.fact)}</div>` : ''}</div><aside class="question-side"><div class="panel side-card"><h3>Spillerne</h3><div class="answer-count">${state.answeredCount}<small> / ${state.players.length} svart</small></div><div class="score-list">${state.players.map(p => `<div class="side-player"><span>${p.emoji}</span><span>${escapeHtml(p.name)}</span><span class="mark">${p.answered ? (isReveal ? (p.correct ? '+100' : '—') : '✓') : '…'}</span></div>`).join('')}</div>${!isReveal ? '<button id="reveal" class="primary-button host-action">Vis fasiten</button>' : `<button id="next" class="primary-button host-action">${state.round >= state.totalRounds ? 'Se resultatene' : 'Neste spørsmål'} →</button>`}</div><div class="panel side-card"><div class="eyebrow">Stilling</div><div class="score-list">${[...state.players].sort((a,b) => b.score-a.score).slice(0,4).map((p,i) => `<div class="side-player"><span class="mark">${i + 1}</span><span>${p.emoji} ${escapeHtml(p.name)}</span><span class="mark">${p.score}</span></div>`).join('')}</div></div></aside></section>`;
}
function renderDrawing() {
  const reveal = state.phase === 'reveal';
  return `<section class="tv-question-layout"><div class="panel question-main"><div class="round-label"><span>Runde ${state.round} av ${state.totalRounds}</span><span>·</span><span>Tegn og gjett</span></div><div class="round-progress"><span style="width:${Math.round((state.round-1)/Math.max(state.totalRounds,1)*100)}%"></span></div>${reveal ? `<p class="reveal-caption">Ordet var</p><h1 class="question-text">${escapeHtml(state.question.text)}</h1>` : `<p class="reveal-caption">${state.artistId ? `${escapeHtml(state.artistName)} tegner` : 'Tegner gjør seg klar'}</p><h1 class="question-text">Se godt etter. Hva blir tegnet?</h1>`}<canvas id="tvDrawing" class="drawing-board" width="1000" height="500" aria-label="Tegningen til spilleren"></canvas>${reveal ? `<div class="fact-box">${state.answeredCount ? `${state.answeredCount} ${state.answeredCount === 1 ? 'spiller gjettet' : 'spillere gjettet'} riktig. Tegneren får 100 ekstrapoeng.` : 'Ingen rakk å gjette ordet denne gangen.'}</div>` : ''}</div><aside class="question-side"><div class="panel side-card"><h3>${reveal ? 'Runden er over' : 'Gjett fra mobilen'}</h3><div class="answer-count">${state.answeredCount}<small> riktig ${state.answeredCount === 1 ? 'gjetning' : 'gjetninger'}</small></div><div class="score-list">${state.players.map(p => `<div class="side-player"><span>${p.emoji}</span><span>${escapeHtml(p.name)}</span><span class="mark">${p.isArtist ? '✏️' : p.answered ? '✓' : '…'}</span></div>`).join('')}</div>${!reveal ? '<button id="reveal" class="primary-button host-action">Vis ordet</button>' : `<button id="next" class="primary-button host-action">${state.round >= state.totalRounds ? 'Se resultatene' : 'Neste tegner'} →</button>`}</div><div class="panel side-card"><div class="eyebrow">Stilling</div><div class="score-list">${[...state.players].sort((a,b) => b.score-a.score).slice(0,4).map((p,i) => `<div class="side-player"><span class="mark">${i+1}</span><span>${p.emoji} ${escapeHtml(p.name)}</span><span class="mark">${p.score}</span></div>`).join('')}</div></div></aside></section>`;
}
function paintDrawing(canvas, strokes) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.fillStyle = '#fffdf8'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#322243'; ctx.lineWidth = Math.max(5, canvas.width / 140); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const points of strokes || []) {
    if (points.length < 2) continue;
    ctx.beginPath(); ctx.moveTo(points[0].x * canvas.width, points[0].y * canvas.height);
    for (const point of points.slice(1)) ctx.lineTo(point.x * canvas.width, point.y * canvas.height);
    ctx.stroke();
  }
}
function renderFinished() {
  const ranked = [...state.players].sort((a,b) => b.score-a.score);
  const places = [ranked[1], ranked[0], ranked[2]];
  const classes = ['second', 'first', 'third'];
  const podium = places.map((p,i) => p ? `<div class="podium-place ${classes[i]}"><div class="podium-emoji">${p.emoji}</div><div class="podium-name">${escapeHtml(p.name)}</div><div class="podium-score">${p.score} POENG</div></div>` : '<div class="podium-place" style="visibility:hidden"></div>').join('');
  return `<section class="panel question-main" style="text-align:center"><div class="eyebrow">${escapeHtml(state.category)} · ${state.totalRounds} runder</div><h1 class="hero-title" style="font-size:clamp(42px,6vw,68px);margin:14px auto">${ranked[0] ? `${ranked[0].emoji} ${escapeHtml(ranked[0].name)}<br><em>tok seieren!</em>` : 'Bra spilt!'}</h1><p class="lead" style="margin:auto">Takk for at dere gjorde stua til spillrom.</p><div class="podium">${podium}</div><button id="playAgain" class="primary-button">Spill en gang til ↻</button></section>`;
}
function renderTv() {
  if (!state) return;
  let content;
  if (state.phase === 'lobby') content = renderLobby();
  else if (state.phase === 'question' || state.phase === 'drawing' || state.phase === 'reveal') content = renderQuestion();
  else content = renderFinished();
  const status = state.phase === 'lobby' ? 'Bli med fra mobilen' : state.phase === 'finished' ? 'Spill ferdig' : `${state.mode === 'draw' ? 'Tegn og gjett' : 'Quiz'} · ${state.round}/${state.totalRounds}`;
  app.innerHTML = `<div class="app-shell">${header(status)}<main class="tv-main">${content}${footer()}</main></div>`;
  if (state.phase === 'lobby') {
    drawQr();
    document.querySelectorAll('[data-mode]').forEach(button => button.onclick = () => { selectedMode = button.dataset.mode; renderTv(); });
    document.querySelectorAll('[data-category]').forEach(button => button.onclick = () => { category = button.dataset.category; renderTv(); });
    document.querySelectorAll('[data-round-count]').forEach(button => button.onclick = () => { roundCount = Number(button.dataset.roundCount); renderTv(); });
    const start = document.querySelector('#startGame'); if (start) start.onclick = () => act('/api/start', { mode: selectedMode, category, count: roundCount });
  }
  if (state.mode === 'draw' && (state.phase === 'drawing' || state.phase === 'reveal')) paintDrawing(document.querySelector('#tvDrawing'), state.strokes);
  document.querySelector('#reveal')?.addEventListener('click', () => act('/api/reveal'));
  document.querySelector('#next')?.addEventListener('click', () => act('/api/next'));
  document.querySelector('#playAgain')?.addEventListener('click', () => act('/api/reset'));
}
function controllerHeader() { return `<div class="controller-brand"><span class="brand-mark">✳</span><span>SOFASPILL</span></div>`; }
function controllerFooter() { return '<div class="mobile-footer">Svar fra mobilen · Se spillet på TV-en</div>'; }
function controllerJoin() {
  const room = new URLSearchParams(location.search).get('room') || '';
  return `<div class="controller-shell"><div class="controller-wrap">${controllerHeader()}<section class="controller-card"><div class="eyebrow">Spillkveld er bedre sammen</div><h1>Hopp inn i sofaen.</h1><p>Skriv inn navnet ditt og romkoden som vises på TV-en. Mobilen blir spillkontrolleren din.</p><form id="joinForm"><label class="controller-label" for="playerName">Hva skal vi kalle deg?</label><input class="controller-input" id="playerName" name="name" maxlength="18" autocomplete="nickname" placeholder="Skriv navnet ditt" required><label class="controller-label" for="roomCode">Romkode</label><input class="controller-input" id="roomCode" name="room" inputmode="numeric" maxlength="4" placeholder="Fire tall" value="${escapeHtml(room)}" required><button class="primary-button controller-submit" id="joinButton">Bli med i spillet →</button><div id="joinError" class="controller-error" role="alert"></div></form></section>${controllerFooter()}</div></div>`;
}
function currentPlayer() { return state?.players?.find(p => p.id === playerId); }
function controllerLobby(player) {
  return `<section class="controller-card you-card"><div class="controller-topline"><span>Rom ${state.roomCode}</span><span>${state.players.length} ${state.players.length === 1 ? 'spiller' : 'spillere'}</span></div><div class="you-emoji">${player.emoji}</div><div class="you-name">Du er med, ${escapeHtml(player.name)}!</div><p>Finn deg godt til rette. Vertskapet starter når alle er klare.</p><div class="waiting-dots"><i></i><i></i><i></i></div><div class="section-line"><div><h3>Rundt bordet</h3></div></div><div class="mini-players">${state.players.map(p => `<span class="mini-player ${p.id === playerId ? 'me' : ''}">${p.emoji} ${escapeHtml(p.name)}</span>`).join('')}</div></section>`;
}
function controllerQuestion(player) {
  const q = state.question;
  if (player.answered) return `<section class="controller-card locked-card"><div class="controller-topline"><span>Runde ${state.round}/${state.totalRounds}</span><span>${escapeHtml(state.category)}</span></div><div class="locked-icon">🔐</div><h1>Svaret ditt er låst inn!</h1><p>Se på TV-en mens de andre svarer.</p><div class="mini-players">${state.players.map(p => `<span class="mini-player ${p.answered ? 'me' : ''}">${p.emoji} ${p.answered ? '✓' : '…'} ${escapeHtml(p.name)}</span>`).join('')}</div></section>`;
  return `<section class="controller-card"><div class="controller-topline"><span>Runde ${state.round}/${state.totalRounds}</span><span>${escapeHtml(state.category)}</span></div><h1 class="mobile-question">${escapeHtml(q.text)}</h1><div class="mobile-options">${q.options.map((option,i) => `<button class="mobile-answer" data-choice="${i}"><span class="letter">${letters[i]}</span><span>${escapeHtml(option)}</span></button>`).join('')}</div><p style="font-size:12px;text-align:center;margin:16px 0 0">Velg ett svar. Du kan ikke endre det etterpå.</p></section>`;
}
function controllerDrawing(player) {
  if (player.isArtist) {
    if (!secretWord) {
      if (privateVersion !== state.version && !privateLoading) loadPrivateWord(state.version);
      return `<section class="controller-card"><div class="controller-topline"><span>Din tegnerunde</span><span>${state.round}/${state.totalRounds}</span></div><h1>Tegn dette ordet</h1><p>Hold ordet skjult. Gjengen ser tegningen på TV-en.</p><div class="secret-word">${privateLoading ? 'Henter ordet …' : 'Gjør klar blyanten!'}</div><div class="drawing-pad-placeholder">${privateLoading ? '✏️' : '⋯'}</div></section>`;
    }
    return `<section class="controller-card"><div class="controller-topline"><span>Din tegnerunde</span><span>${state.round}/${state.totalRounds}</span></div><p style="margin-bottom:6px">Tegn dette uten bokstaver:</p><div class="secret-word">${escapeHtml(secretWord)}</div><canvas id="drawPad" class="draw-pad" width="720" height="420" aria-label="Tegneflate"></canvas><div class="draw-tools"><button class="pill-button" id="clearDrawing">Tøm</button><button class="pill-button" id="undoDrawing">Angre</button></div><p class="draw-tip">Bruk fingeren til å tegne. Tegningen vises på TV-en.</p></section>`;
  }
  if (player.answered) return `<section class="controller-card locked-card"><div class="controller-topline"><span>Tegn og gjett</span><span>${state.round}/${state.totalRounds}</span></div><div class="locked-icon">🎉</div><h1>Du fant ordet!</h1><p>Riktig! Se tegningen og stillingen på TV-en mens resten prøver.</p><div class="feedback-number">${player.score} <span style="font-size:14px;color:var(--muted)">poeng totalt</span></div></section>`;
  return `<section class="controller-card"><div class="controller-topline"><span>Tegn og gjett</span><span>${state.round}/${state.totalRounds}</span></div><h1 class="mobile-question">Hva tror du ${escapeHtml(state.artistName || 'tegneren')} tegner?</h1><p>Se på TV-en og send inn et forslag.</p><form id="guessForm"><label class="controller-label" for="guessInput">Ditt forslag</label><input class="controller-input" id="guessInput" maxlength="50" autocomplete="off" placeholder="Skriv det du tror …" required><button class="primary-button controller-submit">Send gjetning →</button><div id="guessError" class="controller-error" role="alert"></div></form><div class="mini-players">${state.players.filter(p => !p.isArtist).map(p => `<span class="mini-player ${p.answered ? 'me' : ''}">${p.emoji} ${p.answered ? '✓' : '…'} ${escapeHtml(p.name)}</span>`).join('')}</div></section>`;
}
function controllerReveal(player) {
  if (state.mode === 'draw') return controllerDrawReveal(player);
  const q = state.question;
  const answer = player.answer;
  const won = player.correct;
  return `<section class="controller-card"><div class="controller-topline"><span>Fasiten er inne</span><span>Runde ${state.round}/${state.totalRounds}</span></div><div class="locked-icon">${won ? '✨' : '💡'}</div><h1>${won ? 'Full klaff!' : 'Nå vet du det!'}</h1><p>${won ? 'Riktig svar. Godt tenkt!' : answer == null ? 'Du rakk ikke å svare denne runden.' : 'Nesten! Ta med deg den til neste gang.'}</p><div class="feedback-number">${won ? '+100' : '+0'} <span style="font-size:14px;color:var(--muted)">poeng</span></div><div class="mobile-options">${q.options.map((option,i) => `<div class="mobile-answer ${i === q.correctIndex ? 'correct' : (answer === i ? 'wrong' : '')}"><span class="letter">${i === q.correctIndex ? '✓' : letters[i]}</span><span>${escapeHtml(option)}</span></div>`).join('')}</div><div class="fact-mobile">${escapeHtml(q.fact)}</div><p style="font-size:12px;text-align:center">Se på TV-en for neste spørsmål.</p></section>`;
}
function controllerDrawReveal(player) {
  const heading = player.isArtist ? 'Tegningen din er avslørt!' : player.correct ? 'Du fant ordet!' : 'Ordet var dette';
  const message = player.isArtist ? (player.earned ? 'Noen gjettet riktig, så du får tegnerbonus.' : 'Ingen rakk å gjette. Neste runde får en ny tegner.') : player.correct ? 'Godt sett! Du får poeng for den riktige gjetningen.' : 'Nå vet du det til neste runde.';
  return `<section class="controller-card"><div class="controller-topline"><span>Tegn og gjett</span><span>Runde ${state.round}/${state.totalRounds}</span></div><div class="locked-icon">${player.isArtist ? '✏️' : player.correct ? '🎉' : '💡'}</div><h1>${heading}</h1><div class="secret-word">${escapeHtml(state.question.text)}</div><p>${message}</p><div class="fact-mobile">${state.answeredCount} ${state.answeredCount === 1 ? 'spiller gjettet' : 'spillere gjettet'} riktig. Se tegningen og stillingen på TV-en.</div></section>`;
}
function controllerFinished(player) {
  const ranked = [...state.players].sort((a,b) => b.score-a.score);
  return `<section class="controller-card"><div class="controller-topline"><span>Spillet er ferdig</span><span>${state.totalRounds} runder</span></div><div class="locked-icon">🏆</div><h1>${ranked[0]?.id === playerId ? 'Du tok seieren!' : `${escapeHtml(ranked[0]?.name || 'Vinneren')} vant!`}</h1><p>Du endte på <strong style="color:var(--lime)">${player.score} poeng</strong>. Se resultatene på TV-en.</p><div class="score-list">${ranked.map((p,i) => `<div class="mobile-rank ${p.id === playerId ? 'me' : ''}"><span class="rank-num">${i+1}</span><span>${p.emoji} ${escapeHtml(p.name)}</span><span class="rank-score">${p.score} poeng</span></div>`).join('')}</div><p>Når verten starter en ny runde, blir du med automatisk.</p></section>`;
}
function renderController() {
  if (!state) return;
  const player = currentPlayer();
  if (!player) { playerId = ''; localStorage.removeItem('sofaspill-player'); app.innerHTML = controllerJoin(); bindJoin(); return; }
  let content;
  if (state.phase === 'lobby') content = controllerLobby(player);
  else if (state.phase === 'question') content = controllerQuestion(player);
  else if (state.phase === 'drawing') content = controllerDrawing(player);
  else if (state.phase === 'reveal') content = controllerReveal(player);
  else content = controllerFinished(player);
  app.innerHTML = `<div class="controller-shell"><div class="controller-wrap">${controllerHeader()}${content}${controllerFooter()}</div></div>`;
  document.querySelectorAll('[data-choice]').forEach(button => button.onclick = () => act('/api/answer', { playerId, choice: Number(button.dataset.choice) }));
  if (state.phase === 'drawing' && player.isArtist && secretWord) bindDrawingPad();
  const guessForm = document.querySelector('#guessForm');
  if (guessForm) guessForm.onsubmit = async event => { event.preventDefault(); const input = document.querySelector('#guessInput'); try { const result = await post('/api/guess', { playerId, guess: input.value }); if (result.correct) toast('Riktig! Du fant ordet!'); else toast('Nesten! Prøv et annet forslag.') } catch (error) { document.querySelector('#guessError').textContent = error.message; } };
}
async function loadPrivateWord(expectedVersion) {
  privateLoading = true;
  try {
    const response = await fetch(`/api/private?playerId=${encodeURIComponent(playerId)}`, { headers: { 'X-Player-Token': playerToken }, cache: 'no-store' });
    const data = await response.json();
    if (state?.version === expectedVersion && state.phase === 'drawing' && data.isArtist) { secretWord = data.word; privateVersion = expectedVersion; }
  } catch { /* The next state update will retry the private prompt. */ }
  finally { privateLoading = false; if (state?.version === expectedVersion && state.phase === 'drawing') renderController(); }
}
function bindDrawingPad() {
  const canvas = document.querySelector('#drawPad'); if (!canvas) return;
  const ctx = canvas.getContext('2d'); let active = null; let allStrokes = [...(state.strokes || [])];
  const redraw = () => paintDrawing(canvas, allStrokes);
  redraw();
  canvas.onpointerdown = event => {
    event.preventDefault(); canvas.setPointerCapture(event.pointerId);
    const rect = canvas.getBoundingClientRect();
    const point = { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height };
    active = [point]; allStrokes.push(active); redraw();
  };
  canvas.onpointermove = event => {
    if (!active) return;
    const rect = canvas.getBoundingClientRect(); active.push({ x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height }); redraw();
  };
  const finish = async () => {
    if (!active) return;
    const stroke = active; active = null;
    if (stroke.length < 2) { allStrokes.pop(); redraw(); return; }
    try { const result = await post('/api/draw', { playerId, points: stroke }); allStrokes = [...(result.strokes || [])]; redraw(); }
    catch (error) { toast(error.message); }
  };
  canvas.onpointerup = finish; canvas.onpointercancel = finish;
  document.querySelector('#clearDrawing').onclick = async () => { try { const result = await post('/api/draw/clear', { playerId }); allStrokes = result.strokes || []; redraw(); } catch (error) { toast(error.message); } };
  document.querySelector('#undoDrawing').onclick = async () => { try { const result = await post('/api/draw/undo', { playerId }); allStrokes = result.strokes || []; redraw(); } catch (error) { toast(error.message); } };
}
function bindJoin() {
  const form = document.querySelector('#joinForm'); if (!form) return;
  form.addEventListener('submit', async event => {
    event.preventDefault(); if (joining) return;
    const name = form.elements.name.value.trim();
    const room = form.elements.room.value.trim();
    const error = document.querySelector('#joinError');
    const button = document.querySelector('#joinButton');
    joining = true; button.disabled = true; button.textContent = 'Kobler til …'; error.textContent = '';
    try {
      const result = await post('/api/join', { name, room });
      playerId = result.id; playerToken = result.token; localStorage.setItem('sofaspill-player', playerId); localStorage.setItem('sofaspill-token', playerToken); localStorage.setItem('sofaspill-room', room);
      setState(result.state); secretWord = null; privateVersion = -1; renderController();
    } catch (err) { error.textContent = err.message; button.disabled = false; button.textContent = 'Bli med i spillet →'; }
    finally { joining = false; }
  });
}
async function act(url, payload) {
  try { await post(url, payload); }
  catch (error) { toast(error.message); }
}
async function tick() {
  if (polling) return;
  polling = true;
  try {
    const fresh = await getState();
    if (fresh.version !== version) {
      setState(fresh);
      if (isController) renderController(); else renderTv();
    }
  } catch { /* Short network interruptions recover on the next poll. */ }
  finally { polling = false; }
}
async function init() {
  try {
    [state, info] = await Promise.all([getState(), fetch('/api/info', { cache: 'no-store' }).then(r => r.json())]);
    version = state.version;
    if (isController) renderController(); else renderTv();
    setInterval(tick, 750);
  } catch {
    app.innerHTML = `<div class="controller-shell"><div class="controller-wrap">${controllerHeader()}<section class="controller-card"><h1>Får ikke kontakt med spillrommet.</h1><p>Sjekk at spillserveren kjører, og at TV og mobil er på samme trådløse nett.</p><button class="primary-button controller-submit" onclick="location.reload()">Prøv igjen</button></section></div></div>`;
  }
}
init();

