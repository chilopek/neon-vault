(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const money = (n) => Math.floor(n).toLocaleString('ru-RU');
  const random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
  const randomInt = (max) => Math.floor(random() * max);
  const START_BALANCE = 10000;
  const savedBalance = localStorage.getItem('neon-vault-balance');
  let balance = savedBalance === null ? START_BALANCE : Number(savedBalance);
  if (!Number.isFinite(balance) || balance < 0) balance = START_BALANCE;
  let toastTimer;
  const state = { mines: null, roulette: { choice: 'red', spinning: false, rotation: 0, history: [] }, rocket: null, blackjack: null, poker: null };

  function applyAccent(color) {
    if (!/^#[0-9a-f]{6}$/i.test(color)) return;
    const rgb = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
    const luminance = rgb.reduce((sum, channel, i) => sum + channel * [0.2126, 0.7152, 0.0722][i], 0) / 255;
    document.documentElement.style.setProperty('--lime', color);
    document.documentElement.style.setProperty('--accent-ink', luminance > .55 ? '#14200e' : '#ffffff');
    $('theme-custom').value = color;
    document.querySelectorAll('[data-theme]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.theme.toLowerCase() === color.toLowerCase())));
    localStorage.setItem('neon-vault-accent', color);
  }
  const themeMenu = $('theme-menu'), themeToggle = $('theme-toggle');
  const savedAccent = localStorage.getItem('neon-vault-accent');
  applyAccent(savedAccent && /^#[0-9a-f]{6}$/i.test(savedAccent) ? savedAccent : '#c9fa67');
  function closeThemeMenu() { themeMenu.classList.add('hidden'); themeToggle.setAttribute('aria-expanded', 'false'); }
  themeToggle.addEventListener('click', () => {
    const opening = themeMenu.classList.contains('hidden');
    themeMenu.classList.toggle('hidden', !opening);
    themeToggle.setAttribute('aria-expanded', String(opening));
  });
  document.querySelectorAll('[data-theme]').forEach(button => button.addEventListener('click', () => { applyAccent(button.dataset.theme); closeThemeMenu(); }));
  $('theme-custom').addEventListener('input', event => applyAccent(event.target.value));
  document.addEventListener('click', event => { if (!event.target.closest('.theme-picker')) closeThemeMenu(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') closeThemeMenu(); });

  function setBalance(value) {
    balance = Math.max(0, Math.floor(value));
    localStorage.setItem('neon-vault-balance', String(balance));
    $('balance').textContent = money(balance);
    window.dispatchEvent(new Event('neon-balance-change'));
  }
  function notify(message, error = false) {
    const el = $('toast');
    el.textContent = message;
    el.className = 'toast show' + (error ? ' error' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.className = 'toast', 3000);
  }
  function getBet(id) {
    const input = $(id + '-bet');
    const bet = Math.floor(Number(input.value));
    if (!Number.isFinite(bet) || bet < 10) { notify('Минимальная ставка — 10 VC', true); input.focus(); return null; }
    if (bet > balance) { notify('Недостаточно фишек. Восстанови баланс кнопкой ↻', true); input.focus(); return null; }
    input.value = bet;
    return bet;
  }
  function pay(amount) { setBalance(balance + Math.floor(amount)); }
  function spend(amount) { setBalance(balance - amount); }
  function show(view) {
    document.querySelectorAll('.view').forEach(el => el.classList.toggle('active', el.id === 'view-' + view));
    document.querySelectorAll('.nav-item').forEach(el => el.classList.toggle('active', el.dataset.view === view));
    window.scrollTo({ top: 0, behavior: 'smooth' });
    history.replaceState(null, '', '#' + view);
  }
  document.querySelectorAll('[data-view]').forEach(el => el.addEventListener('click', () => show(el.dataset.view)));
  document.querySelectorAll('[data-go]').forEach(el => el.addEventListener('click', () => show(el.dataset.go)));
  document.querySelectorAll('[data-bet]').forEach(el => el.addEventListener('click', () => { $(el.dataset.bet + '-bet').value = el.dataset.value; }));
  $('reset-balance').addEventListener('click', () => {
    if (state.roulette.spinning) { notify('Дождись остановки рулетки', true); return; }
    if (window.NeonVaultExtras?.busy()) { notify('Дождись завершения раунда', true); return; }
    if (state.rocket?.active) cancelAnimationFrame(state.rocket.frame);
    state.rocket = null; state.mines = null; state.blackjack = null; state.poker = null;
    setBalance(START_BALANCE); renderMines(); renderRocket(); renderBlackjack(); renderPoker();
    notify('Баланс восстановлен: 10 000 VC');
  });

  // MINES
  function mineMultiplier(opened, count) {
    if (!opened) return 1;
    let odds = .97;
    for (let i = 0; i < opened; i++) odds *= (25 - i) / (25 - count - i);
    return odds;
  }
  function renderMines() {
    const game = state.mines;
    const board = $('mine-board'); board.innerHTML = '';
    for (let i = 0; i < 25; i++) {
      const cell = document.createElement('button');
      cell.type = 'button'; cell.className = 'mine-cell';
      cell.setAttribute('aria-label', `Клетка ${i + 1}`);
      if (game?.opened.has(i)) { cell.classList.add('safe'); cell.textContent = '✦'; cell.setAttribute('aria-label', `Клетка ${i + 1}: безопасно`); }
      else if (game?.finished && game.mines.has(i)) { cell.classList.add('mine'); cell.textContent = '✹'; cell.setAttribute('aria-label', `Клетка ${i + 1}: мина`); }
      else cell.textContent = '✧';
      if (!game?.active || game.opened.has(i)) cell.disabled = true;
      cell.addEventListener('click', () => openMine(i));
      board.appendChild(cell);
    }
    const mult = game?.active ? mineMultiplier(game.opened.size, game.count) : 1;
    $('mines-multiplier').textContent = mult.toFixed(2) + '×';
    $('mines-payout').textContent = game?.active && game.opened.size ? money(game.bet * mult) + ' VC' : '0 VC';
    $('mines-safe').textContent = (game?.opened.size || 0) + ' открыто';
    $('mines-start').classList.toggle('hidden', !!game?.active);
    $('mines-cashout').classList.toggle('hidden', !game?.active || !game.opened.size);
    $('mine-count').disabled = !!game?.active;
    $('mines-bet').disabled = !!game?.active;
    document.querySelectorAll('[data-bet="mines"]').forEach(el => el.disabled = !!game?.active);
    $('mines-message').textContent = game?.message || 'Выбери ставку и начни раунд';
  }
  $('mines-start').addEventListener('click', () => {
    if (state.mines?.active) return;
    const bet = getBet('mines'); if (bet === null) return;
    const count = Number($('mine-count').value);
    const mines = new Set(); while (mines.size < count) mines.add(randomInt(25));
    spend(bet); state.mines = { bet, count, mines, opened: new Set(), active: true, finished: false, message: 'Найди безопасную клетку' };
    renderMines();
  });
  function openMine(i) {
    const game = state.mines; if (!game?.active || game.opened.has(i)) return;
    if (game.mines.has(i)) { game.active = false; game.finished = true; game.message = `Мина! Потеряно ${money(game.bet)} VC`; notify(game.message, true); }
    else { game.opened.add(i); game.message = `${game.opened.size} безопасных клеток · ${mineMultiplier(game.opened.size, game.count).toFixed(2)}×`;
      if (game.opened.size === 25 - game.count) cashoutMines();
    }
    renderMines();
  }
  function cashoutMines() {
    const game = state.mines; if (!game?.active || !game.opened.size) return;
    const winnings = Math.floor(game.bet * mineMultiplier(game.opened.size, game.count));
    pay(winnings); game.active = false; game.finished = true; game.message = `Выигрыш ${money(winnings)} VC!`;
    notify(`Мины: +${money(winnings - game.bet)} VC`); renderMines();
  }
  $('mines-cashout').addEventListener('click', cashoutMines);

  // ROULETTE
  const wheelOrder = [0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26];
  const redNumbers = new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
  const wheel = $('roulette-wheel');
  wheel.style.background = wheelOrder.map((n,i) => `${n===0?'#45a873':redNumbers.has(n)?'#d65b69':'#161e25'} ${i*360/37}deg ${(i+1)*360/37}deg`).join(',');
  wheel.style.background = `conic-gradient(from -${180/37}deg, ${wheelOrder.map((n,i) => `${n===0?'#45a873':redNumbers.has(n)?'#d65b69':'#161e25'} ${i*360/37}deg ${(i+1)*360/37}deg`).join(',')})`;
  document.querySelectorAll('[data-roulette]').forEach(el => el.addEventListener('click', () => {
    if (state.roulette.spinning) return;
    state.roulette.choice = el.dataset.roulette;
    document.querySelectorAll('[data-roulette]').forEach(b => b.classList.toggle('active', b === el));
    $('roulette-number').classList.toggle('hidden', el.dataset.roulette !== 'number');
  }));
  function rouletteWins(n, choice, pickedNumber) {
    if (choice === 'number') return n === pickedNumber;
    if (n === 0) return false;
    return ({ red: redNumbers.has(n), black: !redNumbers.has(n), even: n % 2 === 0, odd: n % 2 === 1, low: n <= 18, high: n >= 19 })[choice];
  }
  $('roulette-spin').addEventListener('click', () => {
    if (state.roulette.spinning) return;
    const bet = getBet('roulette'); if (bet === null) return;
    if (state.roulette.choice === 'number') {
      const n = Number($('roulette-number').value);
      if (!Number.isInteger(n) || n < 0 || n > 36) { notify('Введи число от 0 до 36', true); return; }
    }
    const pickedNumber = Number($('roulette-number').value);
    const pickedChoice = state.roulette.choice;
    spend(bet); state.roulette.spinning = true; $('roulette-spin').disabled = true;
    $('roulette-number').disabled = true;
    $('roulette-result').innerHTML = '<span>КОЛЕСО ВРАЩАЕТСЯ</span><strong>···</strong>';
    const result = randomInt(37), index = wheelOrder.indexOf(result), slice = 360 / 37;
    const current = state.roulette.rotation;
    const target = Math.ceil(current / 360) * 360 + 360 * 5 - index * slice;
    state.roulette.rotation = target;
    wheel.style.transform = `rotate(${target}deg)`;
    setTimeout(() => {
      const won = rouletteWins(result, pickedChoice, pickedNumber);
      const payout = won ? bet * (pickedChoice === 'number' ? 36 : 2) : 0;
      if (payout) pay(payout);
      const color = result === 0 ? 'green' : redNumbers.has(result) ? 'red' : 'black';
      $('roulette-result').innerHTML = `<span>${won ? 'ПОБЕДА · +' + money(payout - bet) + ' VC' : 'НЕ ПОВЕЗЛО · ЕЩЁ РАЗ?'}</span><strong style="color:${result===0?'#80df9c':redNumbers.has(result)?'#f07983':'#fff'}">${result}</strong>`;
      state.roulette.history.unshift({ result, color }); state.roulette.history = state.roulette.history.slice(0, 9);
      $('roulette-history').innerHTML = state.roulette.history.map(x => `<span class="history-ball ${x.color}">${x.result}</span>`).join('');
      state.roulette.spinning = false; $('roulette-spin').disabled = false; $('roulette-number').disabled = false;
      notify(won ? `Рулетка: +${money(payout - bet)} VC` : `Выпало ${result}. Попробуй ещё раз`, !won);
    }, 4100);
  });

  // ROCKET
  const rocketPath = $('rocket-trail');
  const rocketPathLength = rocketPath.getTotalLength();
  rocketPath.style.strokeDasharray = String(rocketPathLength);
  function renderRocket() {
    const game = state.rocket;
    $('rocket-start').classList.toggle('hidden', !!game?.active);
    $('rocket-cashout').classList.toggle('hidden', !game?.active);
    $('rocket-bet').disabled = !!game?.active;
    document.querySelectorAll('[data-bet="rocket"]').forEach(el => el.disabled = !!game?.active);
    $('rocket-state').textContent = game?.active ? 'В ПОЛЁТЕ' : game?.crashed ? 'ВЗРЫВ' : 'ОЖИДАНИЕ';
    $('rocket-multiplier').textContent = (game?.current || 1).toFixed(2) + '×';
    $('rocket-message').textContent = game?.message || 'Готов к запуску?';
    $('rocket-cashout-value').textContent = money((game?.current || 1) * (game?.bet || 0)) + ' VC';
    const stage = document.querySelector('.rocket-stage');
    const progress = Math.min(1, Math.log(game?.current || 1) / Math.log(25));
    const distance = rocketPathLength * progress;
    const point = rocketPath.getPointAtLength(distance);
    const before = rocketPath.getPointAtLength(Math.max(0, distance - 2));
    const after = rocketPath.getPointAtLength(Math.min(rocketPathLength, distance + 2));
    const angle = Math.atan2((after.y - before.y) * stage.clientHeight / 350, (after.x - before.x) * stage.clientWidth / 700) * 180 / Math.PI;
    const x = `${point.x / 7}%`, y = `${point.y / 3.5}%`;
    const ship = $('rocket-ship'), explosion = $('rocket-explosion');
    ship.style.left = x; ship.style.top = y;
    ship.style.setProperty('--rocket-angle', `${angle}deg`);
    ship.style.setProperty('--fall-distance', `${Math.max(220, stage.clientHeight * (1 - point.y / 350) + 45)}px`);
    explosion.style.left = x; explosion.style.top = y;
    rocketPath.style.strokeDashoffset = String(rocketPathLength - distance);
    stage.classList.toggle('flying', !!game?.active);
    stage.classList.toggle('crashed', !!game?.crashed);
  }
  function crashRocket() {
    const game = state.rocket; if (!game?.active) return;
    game.active = false; game.crashed = true; game.message = `Ракета взорвалась на ${game.current.toFixed(2)}×`;
    addRocketHistory(game.current, true); notify(game.message, true); renderRocket();
  }
  function addRocketHistory(value, crashed) {
    const historyEl = $('rocket-history');
    const item = document.createElement('b'); item.textContent = value.toFixed(2) + '×'; if (crashed && value < 2) item.className = 'low';
    historyEl.prepend(item); while (historyEl.children.length > 8) historyEl.lastChild.remove();
  }
  $('rocket-start').addEventListener('click', () => {
    if (state.rocket?.active) return;
    const bet = getBet('rocket'); if (bet === null) return;
    spend(bet);
    const crashAt = Math.min(25, Math.max(1.01, .99 / Math.max(.025, random())));
    const game = { bet, crashAt, current: 1, active: true, crashed: false, message: 'Лети выше!', start: performance.now(), frame: 0 };
    state.rocket = game;
    const tick = (now) => {
      if (!game.active || state.rocket !== game) return;
      game.current = Math.exp((now - game.start) * .00028);
      if (game.current >= game.crashAt) { game.current = game.crashAt; crashRocket(); return; }
      renderRocket(); game.frame = requestAnimationFrame(tick);
    };
    renderRocket(); game.frame = requestAnimationFrame(tick);
  });
  $('rocket-cashout').addEventListener('click', () => {
    const game = state.rocket; if (!game?.active) return;
    cancelAnimationFrame(game.frame); game.active = false;
    const payout = Math.floor(game.bet * game.current); pay(payout);
    game.message = `Успел! Выплата ${money(payout)} VC`;
    addRocketHistory(game.current, false); renderRocket(); notify(`Ракета: +${money(payout - game.bet)} VC`);
  });

  // CARDS / BLACKJACK
  const suits = ['♠','♥','♦','♣'];
  const ranks = ['2','3','4','5','6','7','8','9','10','J','Q','K','A'];
  function makeDeck() { const deck = []; for (const suit of suits) for (let v=2;v<=14;v++) deck.push({v,rank:ranks[v-2],suit}); for (let i=deck.length-1;i>0;i--) { const j=randomInt(i+1); [deck[i],deck[j]]=[deck[j],deck[i]]; } return deck; }
  function cardHtml(card, small = false) {
    if (!card) return '<div class="card back">✦</div>';
    return `<div class="card${card.suit==='♥'||card.suit==='♦'?' red':''}${small?' small':''}"><small>${card.rank}<em>${card.suit}</em></small>${card.suit}</div>`;
  }
  function bjScore(cards) { let score = cards.reduce((s,c)=>s+(c.v===14?11:Math.min(c.v,10)),0); let aces = cards.filter(c=>c.v===14).length; while(score>21 && aces--)score-=10; return score; }
  function renderBlackjack() {
    const game = state.blackjack, active = !!game?.active;
    $('blackjack-deal').disabled = active;
    $('blackjack-hit').disabled = !active;
    $('blackjack-stand').disabled = !active;
    $('blackjack-double').disabled = !active || game.player.length!==2 || balance<game.bet;
    $('blackjack-bet').disabled = active;
    document.querySelectorAll('[data-bet="blackjack"]').forEach(el => el.disabled = active);
    $('dealer-hand').innerHTML = game ? game.dealer.map((c,i)=>cardHtml(active && i===1?null:c)).join('') : '<div class="card-placeholder">♠</div><div class="card-placeholder">♦</div>';
    $('player-hand').innerHTML = game ? game.player.map(c=>cardHtml(c)).join('') : '<div class="card-placeholder">♣</div><div class="card-placeholder">♥</div>';
    $('dealer-score').textContent = game ? active ? String(bjScore([game.dealer[0]]))+' + ?' : String(bjScore(game.dealer)) : '—';
    $('player-score').textContent = game ? bjScore(game.player) : '—';
    $('blackjack-message').textContent = game?.message || 'Сделай ставку и начни игру';
  }
  function finishBlackjack() {
    const game=state.blackjack; if(!game?.active)return;
    while(bjScore(game.dealer)<17)game.dealer.push(game.deck.pop());
    const p=bjScore(game.player),d=bjScore(game.dealer);
    const natural=p===21&&game.player.length===2;
    const dealerNatural=d===21&&game.dealer.length===2;
    let payout=0;
    if(p>21){game.message='Перебор. Дилер победил.';}
    else if(natural&&!dealerNatural){payout=Math.floor(game.bet*2.5);game.message='Блэкджек! Выплата 3:2.';}
    else if(d>21||p>d){payout=game.bet*2;game.message='Победа! Ты обыграл дилера.';}
    else if(p===d){payout=game.bet;game.message='Ничья. Ставка возвращена.';}
    else game.message='Дилер победил. Попробуй ещё.';
    if(payout)pay(payout);
    game.active=false;renderBlackjack();notify(game.message,payout===0);
  }
  $('blackjack-deal').addEventListener('click',()=>{
    if(state.blackjack?.active)return;
    const bet=getBet('blackjack');if(bet===null)return;spend(bet);
    const deck=makeDeck();const player=[deck.pop(),deck.pop()],dealer=[deck.pop(),deck.pop()];
    state.blackjack={bet,deck,player,dealer,active:true,message:'Ещё карту или хватит?'};
    if(bjScore(player)===21||bjScore(dealer)===21)finishBlackjack(); else renderBlackjack();
  });
  $('blackjack-hit').addEventListener('click',()=>{const g=state.blackjack;if(!g?.active)return;g.player.push(g.deck.pop());if(bjScore(g.player)>=21)finishBlackjack();else renderBlackjack();});
  $('blackjack-stand').addEventListener('click',finishBlackjack);
  $('blackjack-double').addEventListener('click',()=>{const g=state.blackjack;if(!g?.active||g.player.length!==2||balance<g.bet)return;spend(g.bet);g.bet*=2;g.player.push(g.deck.pop());finishBlackjack();});

  // TEXAS HOLD'EM
  const handNames=['Старшая карта','Пара','Две пары','Сет','Стрит','Флеш','Фулл-хаус','Каре','Стрит-флеш'];
  function evaluateFive(cards) {
    const vals=cards.map(c=>c.v).sort((a,b)=>b-a),counts=new Map();vals.forEach(v=>counts.set(v,(counts.get(v)||0)+1));
    const groups=[...counts].sort((a,b)=>b[1]-a[1]||b[0]-a[0]);
    const unique=[...new Set(vals)];if(unique.includes(14))unique.push(1);
    let straight=0;for(let i=0;i<=unique.length-5;i++)if(unique[i]-unique[i+4]===4){straight=unique[i];break;}
    const flush=cards.every(c=>c.suit===cards[0].suit);
    if(flush&&straight)return [8,straight];
    if(groups[0][1]===4)return [7,groups[0][0],groups[1][0]];
    if(groups[0][1]===3&&groups[1][1]===2)return [6,groups[0][0],groups[1][0]];
    if(flush)return [5,...vals];
    if(straight)return [4,straight];
    if(groups[0][1]===3)return [3,groups[0][0],...groups.slice(1).map(g=>g[0]).sort((a,b)=>b-a)];
    if(groups[0][1]===2&&groups[1][1]===2){const pairs=[groups[0][0],groups[1][0]].sort((a,b)=>b-a);return [2,...pairs,groups[2][0]];}
    if(groups[0][1]===2)return [1,groups[0][0],...groups.slice(1).map(g=>g[0]).sort((a,b)=>b-a)];
    return [0,...vals];
  }
  function compareScores(a,b){for(let i=0;i<Math.max(a.length,b.length);i++){const d=(a[i]||0)-(b[i]||0);if(d)return d;}return 0;}
  function bestHand(cards){let best=null;const n=cards.length;for(let a=0;a<n-4;a++)for(let b=a+1;b<n-3;b++)for(let c=b+1;c<n-2;c++)for(let d=c+1;d<n-1;d++)for(let e=d+1;e<n;e++){const score=evaluateFive([cards[a],cards[b],cards[c],cards[d],cards[e]]);if(!best||compareScores(score,best)>0)best=score;}return best;}
  function preflopStrength(cards){const [a,b]=cards;return (a.v+b.v)/28+(a.v===b.v?.38:0)+(a.suit===b.suit?.08:0)+(Math.abs(a.v-b.v)<=2?.05:0);}
  function botStrength(bot,game){if(!game.stage)return preflopStrength(bot.cards);const hand=bestHand([...bot.cards,...game.community.slice(0,game.stage===1?3:game.stage===2?4:5)]);return Math.min(1.25,.36+hand[0]*.16+hand[1]/100);}
  function renderPoker(){
    const g=state.poker,active=!!g?.active;
    $('poker-deal').disabled=active;$('poker-bet').disabled=active;
    document.querySelectorAll('[data-bet="poker"]').forEach(el=>el.disabled=active);
    $('poker-check').disabled=!active||!!g?.awaitingCall&&balance<g.ante;
    $('poker-raise').disabled=!active||!!g?.awaitingCall||balance<g?.ante;
    $('poker-fold').disabled=!active;
    $('poker-check').textContent=g?.awaitingCall?`Уравнять · ${money(g.ante)} VC`:'Далее';
    $('poker-pot').textContent=money(g?.pot||0)+' VC';$('poker-pot-table').textContent=money(g?.pot||0)+' VC';
    $('poker-street').textContent=g?['Префлоп','Флоп','Тёрн','Ривер'][g.stage]:'Ожидание';
    $('poker-player-cards').innerHTML=g?g.player.map(c=>cardHtml(c,true)).join(''):'<div class="card-placeholder">♠</div><div class="card-placeholder">♥</div>';
    const shown=g?(g.stage===0?0:g.stage===1?3:g.stage===2?4:5):0;
    $('community-cards').innerHTML=Array.from({length:5},(_,i)=>g&&i<shown?cardHtml(g.community[i],true):'<div class="card-placeholder small">✦</div>').join('');
    $('poker-hand-name').textContent=g&&shown>=3?handNames[bestHand([...g.player,...g.community.slice(0,shown)])[0]]:'—';
    for(let i=0;i<2;i++){
      const bot=g?.bots[i];$('bot-'+i+'-status').textContent=bot?bot.folded?'Сбросил':g.active?'В игре':bot.winner?'Победитель':'Открыл карты':'Ждёт игру';
      $('bot-'+i+'-cards').innerHTML=bot&&!g.active&&!bot.folded?bot.cards.map(c=>`<span class="mini-card${c.suit==='♥'||c.suit==='♦'?' red':''}">${c.rank}${c.suit}</span>`).join(''):'<span class="mini-back"></span><span class="mini-back"></span>';
    }
    $('poker-message').textContent=g?.message||'Сделай ставку и начни раздачу';
  }
  function pokerWinByFold(){const g=state.poker;g.active=false;pay(g.pot);g.message=`Соперники сбросили карты. Банк ${money(g.pot)} VC твой!`;renderPoker();notify(g.message);}
  function pokerShowdown(){
    const g=state.poker;g.active=false;g.stage=3;
    const candidates=[{name:'Ты',score:bestHand([...g.player,...g.community]),player:true},...g.bots.filter(b=>!b.folded).map(b=>({name:b.name,score:bestHand([...b.cards,...g.community]),bot:b}))];
    candidates.sort((a,b)=>compareScores(b.score,a.score));
    const winners=candidates.filter(c=>compareScores(c.score,candidates[0].score)===0);
    const share=Math.floor(g.pot/winners.length);
    if(winners.some(w=>w.player))pay(share);
    winners.forEach(w=>{if(w.bot)w.bot.winner=true;});
    g.message=winners.some(w=>w.player)?`Твой ${handNames[candidates.find(c=>c.player).score[0]].toLowerCase()}! Выплата ${money(share)} VC.`:`Победил ${winners.map(w=>w.name).join(' и ')} — ${handNames[candidates[0].score[0]].toLowerCase()}.`;
    renderPoker();notify(g.message,!winners.some(w=>w.player));
  }
  function advancePoker(){const g=state.poker;if(g.bots.every(b=>b.folded)){pokerWinByFold();return;}if(g.stage===3){pokerShowdown();return;}g.stage++;g.message=['','Флоп открыт. Твой ход.','Тёрн открыт. Твой ход.','Ривер открыт. Последний ход.'][g.stage];renderPoker();}
  function botsRespondToRaise(){const g=state.poker;for(const bot of g.bots){if(bot.folded)continue;const strength=botStrength(bot,g);const foldChance=g.stage===0?.14:strength<.52?.42:strength<.72?.2:.04;if(random()<foldChance){bot.folded=true;continue;}g.pot+=g.ante;}advancePoker();}
  function botsActAfterCheck(){
    const g=state.poker;let raiser=null;
    for(const bot of g.bots){if(bot.folded)continue;const strength=botStrength(bot,g);if(random()<(strength<.52?.10:.02)){bot.folded=true;continue;}if(!raiser&&balance>=g.ante&&random()<(strength>.85?.34:strength>.65?.15:.04)){raiser=bot;g.pot+=g.ante;}}
    if(g.bots.every(b=>b.folded)){pokerWinByFold();return;}
    if(raiser){
      for(const bot of g.bots){
        if(bot===raiser||bot.folded)continue;
        if(random()<(botStrength(bot,g)<.58?.34:.08))bot.folded=true;
        else g.pot+=g.ante;
      }
      g.awaitingCall=true;g.message=`${raiser.name} повышает на ${money(g.ante)} VC. Уравняй или сбрось карты.`;renderPoker();
    }else advancePoker();
  }
  $('poker-deal').addEventListener('click',()=>{
    if(state.poker?.active)return;const ante=getBet('poker');if(ante===null)return;spend(ante);
    const deck=makeDeck(),player=[deck.pop(),deck.pop()],bots=[{name:'Vega',cards:[deck.pop(),deck.pop()],folded:false},{name:'Nova',cards:[deck.pop(),deck.pop()],folded:false}],community=Array.from({length:5},()=>deck.pop());
    state.poker={ante,player,bots,community,pot:ante*3,stage:0,active:true,awaitingCall:false,message:'Префлоп. Посмотри на карты и сделай ход.'};renderPoker();
  });
  $('poker-check').addEventListener('click',()=>{const g=state.poker;if(!g?.active)return;if(g.awaitingCall){if(balance<g.ante){notify('Не хватает фишек для уравнивания',true);return;}spend(g.ante);g.pot+=g.ante;g.awaitingCall=false;advancePoker();}else botsActAfterCheck();});
  $('poker-raise').addEventListener('click',()=>{const g=state.poker;if(!g?.active||g.awaitingCall)return;if(balance<g.ante){notify('Не хватает фишек для рейза',true);return;}spend(g.ante);g.pot+=g.ante;botsRespondToRaise();});
  $('poker-fold').addEventListener('click',()=>{const g=state.poker;if(!g?.active)return;g.active=false;g.message='Ты сбросил карты. Раздача завершена.';renderPoker();notify(g.message,true);});

  window.NeonVault = { getBalance: () => balance, getBet, spend, pay, notify, random, randomInt, money, show };
  setBalance(balance); renderMines(); renderRocket(); renderBlackjack(); renderPoker();
  const initial=location.hash.slice(1);if(['home','mines','roulette','rocket','blackjack','poker','upgrade','battle','slots'].includes(initial))show(initial);
})();
