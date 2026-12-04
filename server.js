const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT || 4173);
const ROOT = __dirname;
const questions = require('./questions');
const words = require('./words');
const players = new Map();
let roomCode = String(Math.floor(1000 + Math.random() * 9000));
let game = { phase: 'lobby', mode: 'quiz', category: 'Blandet', rounds: [], round: 0, strokes: [] };
let version = 0;

function touch() { version += 1; }
function setDrawArtist() { game.artistId = [...players.keys()][game.round % players.size] || null; }
function lanAddresses() {
  const addresses = [];
  for (const interfaces of Object.values(os.networkInterfaces())) {
    for (const info of interfaces || []) {
      if ((info.family === 'IPv4' || info.family === 4) && !info.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(info.address)) addresses.push(info.address);
    }
  }
  return [...new Set(addresses)];
}
function currentQuestion() { return game.rounds[game.round] || null; }
function playerFor(data) {
  const player = players.get(String(data.playerId || ''));
  return player && player.token === data.playerToken ? player : null;
}
function publicState() {
  const q = currentQuestion();
  return {
    version, roomCode, phase: game.phase, mode: game.mode, category: game.category,
    round: game.round + 1, totalRounds: game.rounds.length,
    artistId: game.mode === 'draw' ? game.artistId : null,
    artistName: game.mode === 'draw' ? players.get(game.artistId)?.name : null,
    question: q ? game.mode === 'quiz' ? { text: q.text, options: q.options, correctIndex: game.phase === 'reveal' || game.phase === 'finished' ? q.correctIndex : null, fact: game.phase === 'reveal' || game.phase === 'finished' ? q.fact : null } : { text: game.phase === 'reveal' || game.phase === 'finished' ? q.word : 'Hva tror du det er?', word: game.phase === 'reveal' || game.phase === 'finished' ? q.word : null } : null,
    strokes: game.mode === 'draw' ? game.strokes : [],
    answeredCount: game.mode === 'draw' ? [...players.values()].filter(p => p.guessedRound === game.round && p.guessedCorrect).length : [...players.values()].filter(p => p.answeredRound === game.round).length,
    players: [...players.values()].map(p => ({ id: p.id, name: p.name, emoji: p.emoji, score: p.score, isArtist: game.mode === 'draw' && p.id === game.artistId, answered: game.mode === 'draw' ? p.guessedRound === game.round && p.guessedCorrect : p.answeredRound === game.round, answer: game.phase === 'reveal' || game.phase === 'finished' ? p.lastAnswer : null, correct: game.phase === 'reveal' || game.phase === 'finished' ? (game.mode === 'draw' ? p.guessedRound === game.round && p.guessedCorrect : p.lastCorrect) : null, earned: game.phase === 'reveal' || game.phase === 'finished' ? p.lastEarned : null, guess: game.phase === 'reveal' || game.phase === 'finished' ? p.lastGuess : null }))
  };
}
function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify(data));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => { body += chunk; if (body.length > 1_000_000) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(body || '{}')); } catch { reject(new Error('Ugyldig forespørsel.')); } });
    req.on('error', reject);
  });
}
function fail(res, message, status = 400) { json(res, status, { error: message }); }
function sample(items, count) {
  const pool = [...items];
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  return pool.slice(0, Math.min(count, pool.length));
}
function randomizeQuizAnswers(items) {
  return items.map(item => {
    const order = [0, 1, 2, 3];
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    return { ...item, options: order.map(i => item.options[i]), correctIndex: order.indexOf(item.correctIndex) };
  });
}
async function api(req, res, url) {
  if (req.method === 'GET' && url.pathname === '/api/info') {
    const addresses = lanAddresses();
    return json(res, 200, { port: PORT, addresses, joinUrl: `http://${addresses[0] || '127.0.0.1'}:${PORT}/play?room=${roomCode}` });
  }
  if (req.method === 'GET' && url.pathname === '/api/state') return json(res, 200, publicState());
  if (req.method === 'GET' && url.pathname === '/api/private') {
    const p = players.get(url.searchParams.get('playerId') || '');
    const isArtist = Boolean(p && p.token === req.headers['x-player-token'] && game.mode === 'draw' && game.phase === 'drawing' && p.id === game.artistId);
    return json(res, 200, { isArtist, word: isArtist ? currentQuestion()?.word : null });
  }
  if (req.method !== 'POST') return fail(res, 'Ukjent forespørsel.', 404);
  let data;
  try { data = await readBody(req); } catch (error) { return fail(res, error.message); }

  if (url.pathname === '/api/join') {
    if (String(data.room || '') !== roomCode) return fail(res, 'Romkoden stemmer ikke. Be verten vise koden på nytt.');
    const name = String(data.name || '').trim().replace(/\s+/g, ' ').slice(0, 18);
    if (name.length < 1) return fail(res, 'Skriv inn et navn først.');
    const id = crypto.randomUUID();
    const token = crypto.randomBytes(32).toString('hex');
    players.set(id, { id, token, name, emoji: ['🦊', '🐸', '🐼', '🦄', '🐙', '🐯', '🐧', '🐝'][Math.floor(Math.random() * 8)], score: 0, answeredRound: -1, guessedRound: -1, guessedCorrect: false, lastGuess: '', lastAnswer: null, lastCorrect: null, lastEarned: 0 });
    touch();
    return json(res, 200, { id, token, state: publicState() });
  }
  if (url.pathname === '/api/start') {
    if (players.size === 0) return fail(res, 'Få med minst én spiller først.');
    const mode = data.mode === 'draw' ? 'draw' : 'quiz';
    if (mode === 'draw' && players.size < 2) return fail(res, 'Tegn og gjett trenger minst to spillere.');
    const category = String(data.category || 'Blandet');
    const count = Math.min(10, Math.max(5, Number(data.count || 8)));
    const all = mode === 'draw' ? words.map(word => ({ word })) : category === 'Blandet' ? Object.values(questions).flat() : (questions[category] || []);
    if (!all.length) return fail(res, 'Fant ikke spørsmål i denne kategorien.');
    const rounds = sample(all, count);
    game = { phase: mode === 'draw' ? 'drawing' : 'question', mode, category: mode === 'draw' ? 'Tegn og gjett' : category, rounds: mode === 'quiz' ? randomizeQuizAnswers(rounds) : rounds, round: 0, strokes: [] };
    if (mode === 'draw') setDrawArtist();
    for (const p of players.values()) { p.score = 0; p.answeredRound = -1; p.guessedRound = -1; p.guessedCorrect = false; p.lastGuess = ''; p.lastAnswer = null; p.lastCorrect = null; p.lastEarned = 0; }
    touch();
    return json(res, 200, publicState());
  }
  if (url.pathname === '/api/answer') {
    const p = playerFor(data);
    if (!p) return fail(res, 'Spilleren ble ikke funnet. Gå inn i rommet på nytt.', 404);
    if (game.mode !== 'quiz' || game.phase !== 'question') return fail(res, 'Det er ikke åpent for svar akkurat nå.');
    if (p.answeredRound === game.round) return fail(res, 'Svaret ditt er allerede låst inn.');
    const choice = Number(data.choice);
    if (!Number.isInteger(choice) || choice < 0 || choice > 3) return fail(res, 'Velg ett av svaralternativene.');
    p.answeredRound = game.round; p.lastAnswer = choice;
    touch();
    return json(res, 200, publicState());
  }
  if (url.pathname === '/api/draw') {
    const artistId = publicState().artistId;
    const actor = playerFor(data);
    if (game.mode !== 'draw' || game.phase !== 'drawing' || actor?.id !== artistId) return fail(res, 'Bare tegneren kan tegne akkurat nå.');
    const points = Array.isArray(data.points) ? data.points.slice(0, 700).map(p => ({ x: Math.max(0, Math.min(1, Number(p.x))), y: Math.max(0, Math.min(1, Number(p.y))) })).filter(p => Number.isFinite(p.x) && Number.isFinite(p.y)) : [];
    if (points.length < 2) return fail(res, 'Tegningen trenger minst to punkter.');
    if (game.strokes.length < 80) game.strokes.push(points);
    touch();
    return json(res, 200, publicState());
  }
  if (url.pathname === '/api/draw/clear') {
    const actor = playerFor(data);
    if (game.mode !== 'draw' || game.phase !== 'drawing' || actor?.id !== publicState().artistId) return fail(res, 'Bare tegneren kan tømme tegningen.');
    game.strokes = []; touch();
    return json(res, 200, publicState());
  }
  if (url.pathname === '/api/draw/undo') {
    const actor = playerFor(data);
    if (game.mode !== 'draw' || game.phase !== 'drawing' || actor?.id !== publicState().artistId) return fail(res, 'Bare tegneren kan angre tegningen.');
    game.strokes.pop(); touch();
    return json(res, 200, publicState());
  }
  if (url.pathname === '/api/guess') {
    const p = playerFor(data);
    if (!p) return fail(res, 'Spilleren ble ikke funnet. Gå inn i rommet på nytt.', 404);
    if (game.mode !== 'draw' || game.phase !== 'drawing') return fail(res, 'Det er ikke åpent for gjetting akkurat nå.');
    if (p.id === publicState().artistId) return fail(res, 'Tegneren skal ikke gjette sitt eget ord.');
    if (p.guessedRound === game.round && p.guessedCorrect) return fail(res, 'Du har allerede gjettet riktig.');
    const guess = String(data.guess || '').trim().slice(0, 50);
    if (!guess) return fail(res, 'Skriv inn et forslag først.');
    p.lastGuess = guess;
    const normalize = value => value.toLocaleLowerCase('nb-NO').replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/å/g, 'a').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
    const correct = normalize(guess) === normalize(currentQuestion().word);
    if (correct) {
      const earlier = [...players.values()].filter(other => other.guessedRound === game.round && other.guessedCorrect).length;
      p.lastEarned = Math.max(100, 300 - earlier * 100); p.score += p.lastEarned; p.guessedRound = game.round; p.guessedCorrect = true;
    }
    if (correct) touch();
    return json(res, 200, { state: publicState(), correct });
  }
  if (url.pathname === '/api/reveal') {
    if (game.mode === 'draw' && game.phase === 'drawing') {
      const artist = players.get(publicState().artistId);
      const correctCount = [...players.values()].filter(p => p.guessedRound === game.round && p.guessedCorrect).length;
      if (artist && correctCount > 0) { artist.score += 100; artist.lastEarned = 100; }
      game.phase = 'reveal'; touch();
      return json(res, 200, publicState());
    }
    if (game.phase !== 'question') return fail(res, 'Det finnes ikke et aktivt spørsmål å vise fasiten på.');
    const q = currentQuestion();
    for (const p of players.values()) {
      p.lastCorrect = p.answeredRound === game.round && p.lastAnswer === q.correctIndex;
      p.lastEarned = p.lastCorrect ? 100 : 0;
      p.score += p.lastEarned;
    }
    game.phase = 'reveal'; touch();
    return json(res, 200, publicState());
  }
  if (url.pathname === '/api/next') {
    if (game.phase !== 'reveal') return fail(res, 'Vis fasiten før du går videre.');
    game.round += 1;
    if (game.round >= game.rounds.length) game.phase = 'finished';
    else game.phase = game.mode === 'draw' ? 'drawing' : 'question';
    if (game.mode === 'draw' && game.phase === 'drawing') { game.strokes = []; setDrawArtist(); }
    for (const p of players.values()) { p.guessedCorrect = false; p.lastGuess = ''; p.lastEarned = 0; }
    for (const p of players.values()) { p.lastAnswer = null; p.lastCorrect = null; p.lastEarned = 0; }
    touch();
    return json(res, 200, publicState());
  }
  if (url.pathname === '/api/reset') {
    game = { phase: 'lobby', mode: 'quiz', category: 'Blandet', rounds: [], round: 0, strokes: [], artistId: null };
    for (const p of players.values()) { p.score = 0; p.answeredRound = -1; p.guessedRound = -1; p.guessedCorrect = false; p.lastGuess = ''; p.lastAnswer = null; p.lastCorrect = null; p.lastEarned = 0; }
    touch();
    return json(res, 200, publicState());
  }
  return fail(res, 'Ukjent forespørsel.', 404);
}

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (url.pathname.startsWith('/api/')) return api(req, res, url).catch(error => { console.error(error); if (!res.headersSent) fail(res, 'Noe gikk galt på spillserveren.', 500); });
  const routes = { '/': 'index.html', '/play': 'index.html', '/app.js': 'app.js', '/style.css': 'style.css', '/manifest.webmanifest': 'manifest.webmanifest', '/icon.svg': 'icon.svg', '/vendor/qrcode.js': 'node_modules/qrcode-generator/dist/qrcode.js' };
  const relative = routes[url.pathname];
  if (!relative) return fail(res, 'Fant ikke siden.', 404);
  const file = path.resolve(ROOT, relative);
  if (!file.startsWith(ROOT + path.sep)) return fail(res, 'Ugyldig filsti.', 400);
  fs.readFile(file, (error, content) => {
    if (error) return fail(res, 'Kunne ikke lese appfilen.', 404);
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(content);
  });
});
server.listen(PORT, '0.0.0.0', () => {
  console.log(`SofaSpill kjører på port ${PORT}.`);
  for (const address of lanAddresses()) console.log(`TV:   http://${address}:${PORT}`);
  console.log('Stopp serveren med Ctrl+C.');
});
