(() => {
  'use strict';
  const api = window.NeonVault;
  const $ = id => document.getElementById(id);
  const items = [
    { id:'spark', name:'Пистолет «Искра»', rarity:'ОБЫЧНЫЙ', price:75, icon:'✦', color:'#a8d7ef' },
    { id:'pulse', name:'Пистолет «Импульс»', rarity:'ОБЫЧНЫЙ', price:125, icon:'⌁', color:'#9cebd4' },
    { id:'orbit', name:'Клинок «Орбита»', rarity:'РЕДКИЙ', price:200, icon:'◈', color:'#86d5f5' },
    { id:'ember', name:'Винтовка «Жар»', rarity:'РЕДКИЙ', price:350, icon:'✹', color:'#f5aa75' },
    { id:'prism', name:'Клинок «Призма»', rarity:'ЭПИЧЕСКИЙ', price:550, icon:'◇', color:'#bd9cfa' },
    { id:'echo', name:'Винтовка «Эхо»', rarity:'ЭПИЧЕСКИЙ', price:900, icon:'❖', color:'#8fe9ea' },
    { id:'nova', name:'Перчатки «Нова»', rarity:'ЛЕГЕНДАРНЫЙ', price:1500, icon:'✧', color:'#f29cae' },
    { id:'storm', name:'Клинок «Шторм»', rarity:'ЛЕГЕНДАРНЫЙ', price:2500, icon:'⚡', color:'#92b9ff' },
    { id:'solar', name:'Винтовка «Солнце»', rarity:'МИФИЧЕСКИЙ', price:4000, icon:'☼', color:'#ffcf76' },
    { id:'void', name:'Клинок «Бездна»', rarity:'МИФИЧЕСКИЙ', price:6500, icon:'✷', color:'#b59aff' },
    { id:'zenith', name:'Перчатки «Зенит»', rarity:'РЕЛИКВИЯ', price:10500, icon:'♛', color:'#f9b8e2' },
    { id:'eclipse', name:'Клинок «Затмение»', rarity:'РЕЛИКВИЯ', price:17000, icon:'✺', color:'#ffe091' }
  ];
  const itemById = id => items.find(item => item.id === id);
  const uid = () => crypto.randomUUID();
  const load = (key, fallback) => { try { const value = JSON.parse(localStorage.getItem(key)); return value ?? fallback; } catch { return fallback; } };
  let inventory = load('neon-vault-items-v1', null);
  if (!Array.isArray(inventory)) inventory = [{ uid:uid(), id:'pulse' }, { uid:uid(), id:'orbit' }];
  inventory = inventory.filter(entry => entry && typeof entry.uid === 'string' && itemById(entry.id));
  const savedWishes = load('neon-vault-wishes-v1', []);
  let wishes = new Set((Array.isArray(savedWishes) ? savedWishes : []).filter(id => itemById(id)));
  let itemTab = 'shop', sourceMode = 'wallet', sourceUid = null, targetId = null;
  let upgradeBusy = false, upgradeResult = '', upgradeRoll = null, upgradeRound = null, upgradeTimer = null;
  let battleUid = inventory[0]?.uid || null, battleBusy = false, battleResult = '', battleRound = null, battleTimer = null;
  let slotsBusy = false, slotsInterval = null, slotsTimer = null, slotWins = [], slotHistory = [];
  const saveInventory = () => localStorage.setItem('neon-vault-items-v1', JSON.stringify(inventory));
  const saveWishes = () => localStorage.setItem('neon-vault-wishes-v1', JSON.stringify([...wishes]));
  saveInventory();

  function sourceItem() { return inventory.find(entry => entry.uid === sourceUid); }
  function sourceValue() { return sourceMode === 'item' ? itemById(sourceItem()?.id)?.price || 0 : Math.floor(Number($('upgrade-bet').value)) || 0; }
  function selectedTarget() { return itemById(targetId); }
  function chanceFor(stake, target) { return stake > 0 && target && target.price > stake ? Math.min(90, 92 * stake / target.price) : 0; }
  function renderUpgrade() {
    const source = sourceItem(), snapshot = upgradeBusy || upgradeResult ? upgradeRound : null;
    const sourceDef = snapshot?.sourceDef || itemById(source?.id), target = snapshot?.target || selectedTarget(), stake = snapshot?.stake ?? sourceValue();
    const chance = snapshot?.chance ?? chanceFor(stake, target);
    $('upgrade-wallet').classList.toggle('active', sourceMode === 'wallet');
    $('upgrade-item').classList.toggle('active', sourceMode === 'item');
    $('upgrade-wallet-controls').classList.toggle('hidden', sourceMode !== 'wallet');
    $('upgrade-item-controls').classList.toggle('hidden', sourceMode !== 'item');
    $('upgrade-source-name').textContent = sourceDef ? `${sourceDef.name} · ${api.money(sourceDef.price)} VC` : 'Выбери предмет в инвентаре';
    $('upgrade-target-name').textContent = target ? target.name : 'Не выбрана';
    $('upgrade-odds').textContent = chance ? chance.toFixed(1) + '%' : '—';
    $('upgrade-ring-value').textContent = chance ? chance.toFixed(1) + '%' : '—';
    $('upgrade-ring').style.setProperty('--chance', chance + '%');
    document.querySelector('.upgrade-track').style.setProperty('--chance', chance + '%');
    $('upgrade-from-visual').innerHTML = sourceMode === 'item' && sourceDef ? `<span style="color:${sourceDef.color}">${sourceDef.icon}</span><strong>${sourceDef.name}</strong><small>${api.money(sourceDef.price)} VC</small>` : `<span>◆</span><strong>Баланс VC</strong><small>${api.money(stake)} VC</small>`;
    $('upgrade-to-visual').innerHTML = target ? `<span style="color:${target.color}">${target.icon}</span><strong>${target.name}</strong><small>${api.money(target.price)} VC</small>` : '<span>◇</span><strong>Выбери цель</strong><small>Магазин ниже</small>';
    $('upgrade-start').disabled = upgradeBusy || !chance || sourceMode === 'item' && !source || sourceMode === 'wallet' && stake > api.getBalance();
    $('upgrade-bet').disabled = upgradeBusy || sourceMode !== 'wallet';
    document.querySelectorAll('[data-bet="upgrade"]').forEach(button => button.disabled = upgradeBusy || sourceMode !== 'wallet');
    $('upgrade-state').textContent = upgradeBusy ? 'УЛУЧШЕНИЕ' : upgradeResult ? 'РАУНД ЗАВЕРШЁН' : 'ГОТОВ К ЗАПУСКУ';
    document.querySelector('.upgrade-surface').classList.toggle('rolling', upgradeBusy);
    document.querySelector('.upgrade-surface').classList.toggle('won', upgradeResult === 'won');
    document.querySelector('.upgrade-surface').classList.toggle('lost', upgradeResult === 'lost');
    if (!upgradeBusy && upgradeRoll !== null) $('upgrade-marker').style.left = `${upgradeRoll}%`;
    if (!upgradeBusy && upgradeRoll === null) $('upgrade-marker').style.left = '0%';
    if (!upgradeBusy && !upgradeResult) $('upgrade-message').textContent = chance ? `Шанс ${chance.toFixed(1)}%. Запускай апгрейд.` : sourceMode === 'item' && !source ? 'Выбери исходный предмет в инвентаре' : 'Выбери цель дороже исходной ставки';
    $('inventory-count').textContent = inventory.length;
  }
  function renderItemGrid() {
    document.querySelectorAll('[data-item-tab]').forEach(button => button.classList.toggle('active', button.dataset.itemTab === itemTab));
    const pool = itemTab === 'inventory' ? inventory.map(entry => ({...itemById(entry.id),uid:entry.uid})) : items.filter(item => itemTab === 'shop' || wishes.has(item.id));
    const grid = $('item-grid');
    if (!pool.length) { grid.innerHTML = `<div class="item-empty">${itemTab === 'inventory' ? 'Инвентарь пуст. Купи предмет в магазине или выиграй апгрейд.' : 'Здесь пока нет предметов. Нажми ♡ на карточке в магазине.'}</div>`; return; }
    const stake = sourceValue();
    grid.innerHTML = pool.map(item => {
      const owned = !!item.uid, selected = owned ? sourceUid === item.uid && sourceMode === 'item' : targetId === item.id;
      const actions = owned
        ? `<button data-action="use" data-uid="${item.uid}" ${upgradeBusy || battleBusy ? 'disabled' : ''}>Использовать</button><button data-action="sell" data-uid="${item.uid}" ${upgradeBusy || battleBusy ? 'disabled' : ''}>Продать</button>`
        : `<button data-action="target" data-id="${item.id}" ${upgradeBusy || item.price <= stake ? 'disabled' : ''}>Цель</button><button data-action="buy" data-id="${item.id}" ${upgradeBusy || item.price > api.getBalance() ? 'disabled' : ''}>Купить</button>`;
      return `<div class="item-card${selected ? ' selected' : ''}" style="--item-accent:${item.color}"><div class="item-card-top"><span>${item.rarity}</span><button class="wish-btn${wishes.has(item.id) ? ' active' : ''}" data-action="wish" data-id="${item.id}" type="button" aria-label="${wishes.has(item.id) ? 'Убрать из желаемого' : 'Добавить в желаемое'}">${wishes.has(item.id) ? '♥' : '♡'}</button></div><div class="item-art">${item.icon}</div><div class="item-card-name">${item.name}</div><div class="item-card-value">${api.money(item.price)} VC</div><div class="item-card-actions">${actions}</div></div>`;
    }).join('');
  }
  function renderAllItems() { renderUpgrade(); renderItemGrid(); renderBattle(); }
  function clearUpgradeResult() { upgradeResult = ''; upgradeRound = null; upgradeRoll = null; }
  $('upgrade-wallet').addEventListener('click', () => { if (upgradeBusy) return; sourceMode = 'wallet'; clearUpgradeResult(); renderAllItems(); });
  $('upgrade-item').addEventListener('click', () => { if (upgradeBusy) return; sourceMode = 'item'; if (!sourceItem()) sourceUid = inventory[0]?.uid || null; itemTab = 'inventory'; clearUpgradeResult(); renderAllItems(); });
  $('upgrade-clear-item').addEventListener('click', () => { if (upgradeBusy) return; sourceUid = null; clearUpgradeResult(); renderAllItems(); });
  $('upgrade-bet').addEventListener('input', () => { clearUpgradeResult(); renderAllItems(); });
  document.querySelectorAll('[data-bet="upgrade"]').forEach(button => button.addEventListener('click', () => { clearUpgradeResult(); renderAllItems(); }));
  document.querySelectorAll('[data-item-tab]').forEach(button => button.addEventListener('click', () => { itemTab = button.dataset.itemTab; renderItemGrid(); }));
  $('item-grid').addEventListener('click', event => {
    const button = event.target.closest('[data-action]'); if (!button || button.disabled) return;
    const { action, id, uid: chosenUid } = button.dataset;
    if (action === 'wish') { wishes.has(id) ? wishes.delete(id) : wishes.add(id); saveWishes(); renderItemGrid(); return; }
    if (upgradeBusy || battleBusy) return;
    if (action === 'target') { targetId = id; clearUpgradeResult(); renderAllItems(); return; }
    if (action === 'buy') { const item = itemById(id); if (api.getBalance() < item.price) { api.notify('Недостаточно фишек для покупки', true); return; } api.spend(item.price); inventory.push({uid:uid(),id}); saveInventory(); api.notify(`${item.name} добавлен в инвентарь`); renderAllItems(); return; }
    const entry = inventory.find(item => item.uid === chosenUid); if (!entry) return;
    if (action === 'use') { sourceMode = 'item'; sourceUid = chosenUid; clearUpgradeResult(); renderAllItems(); return; }
    if (action === 'sell') { const item = itemById(entry.id); inventory = inventory.filter(x => x.uid !== chosenUid); if (sourceUid === chosenUid) { sourceUid = null; clearUpgradeResult(); } if (battleUid === chosenUid) battleUid = inventory[0]?.uid || null; api.pay(item.price); saveInventory(); api.notify(`${item.name} продан за ${api.money(item.price)} VC`); renderAllItems(); }
  });
  $('upgrade-start').addEventListener('click', () => {
    if (upgradeBusy) return;
    const target = selectedTarget();
    const stake = sourceMode === 'wallet' ? api.getBet('upgrade') : sourceValue();
    if (stake === null) return;
    const chance = chanceFor(stake, target);
    if (!chance) { api.notify('Выбери цель дороже исходного предмета или ставки', true); return; }
    const sourceDef = sourceMode === 'item' ? itemById(sourceItem()?.id) : null;
    if (sourceMode === 'item') { if (!sourceItem()) { api.notify('Выбери предмет в инвентаре', true); return; } inventory = inventory.filter(entry => entry.uid !== sourceUid); sourceUid = null; saveInventory(); }
    else api.spend(stake);
    upgradeBusy = true; upgradeResult = ''; upgradeRoll = null; upgradeRound = { sourceDef, target, stake, chance };
    const roll = api.random() * 100, won = roll < chance;
    const surface = document.querySelector('.upgrade-surface'); surface.classList.remove('won','lost');
    $('upgrade-message').textContent = 'Идёт апгрейд…';
    renderAllItems();
    upgradeTimer = setTimeout(() => {
      upgradeBusy = false; upgradeResult = won ? 'won' : 'lost'; upgradeRoll = roll;
      if (won) { inventory.push({uid:uid(),id:target.id}); saveInventory(); $('upgrade-message').textContent = `Успех! ${target.name} в инвентаре.`; api.notify(`Апгрейд успешен: ${target.name}`); }
      else { $('upgrade-message').textContent = `Неудача. Выпало ${roll.toFixed(1)} при шансе ${chance.toFixed(1)}%.`; api.notify('Апгрейд не удался', true); }
      renderAllItems();
    }, 1900);
  });

  function selectedBattleEntry() { return inventory.find(entry => entry.uid === battleUid); }
  function renderBattle() {
    if (!battleBusy && !selectedBattleEntry()) battleUid = inventory[0]?.uid || null;
    const selected = selectedBattleEntry(), item = itemById(selected?.id), round = battleRound;
    const select = $('battle-item-select');
    const inBattle = battleBusy && round && !inventory.some(entry => entry.uid === round.entry.uid) ? `<option value="${round.entry.uid}" selected>${round.item.name} · ${api.money(round.item.price)} VC (в игре)</option>` : '';
    select.innerHTML = inBattle + (inventory.length ? inventory.map(entry => { const def = itemById(entry.id); return `<option value="${entry.uid}"${entry.uid === battleUid && !inBattle ? ' selected' : ''}>${def.name} · ${api.money(def.price)} VC</option>`; }).join('') : inBattle ? '' : '<option value="">Нет предметов</option>');
    select.disabled = battleBusy || !inventory.length;
    $('battle-start').disabled = battleBusy || !selected;
    $('battle-item-value').textContent = item ? `${api.money(item.price)} VC` : '—';
    $('battle-pot').textContent = item ? `${api.money(item.price * 2)} VC` : '—';
    $('battle-pot-stage').textContent = round ? `${api.money(round.item.price * 2)} VC` : item ? `${api.money(item.price * 2)} VC` : '—';
    $('battle-player-art').textContent = round?.item.icon || item?.icon || '◇';
    $('battle-player-name').textContent = round?.item.name || item?.name || 'Выбери предмет';
    $('battle-bot-art').textContent = round?.bot.icon || '◇';
    $('battle-bot-name').textContent = round?.bot.name || 'Ждёт игрока';
    $('battle-player-score').textContent = round?.revealed ? round.playerScore.toFixed(1) : '—';
    $('battle-bot-score').textContent = round?.revealed ? round.botScore.toFixed(1) : '—';
    $('battle-state').textContent = battleBusy ? 'БАТЛ ИДЁТ' : battleResult ? 'ЗАВЕРШЁН' : 'ОЖИДАНИЕ';
    const surface = document.querySelector('.battle-surface');
    surface.classList.toggle('running', battleBusy); surface.classList.toggle('won', battleResult === 'won'); surface.classList.toggle('lost', battleResult === 'lost');
    if (round?.revealed) $('battle-pointer').style.left = round.playerScore > round.botScore ? '25%' : '75%';
  }
  $('battle-item-select').addEventListener('change', event => { battleUid = event.target.value; battleRound = null; battleResult = ''; renderBattle(); });
  $('battle-start').addEventListener('click', () => {
    if (battleBusy) return;
    const entry = selectedBattleEntry(); if (!entry) { api.notify('Сначала выбери предмет', true); return; }
    const item = itemById(entry.id), bot = items.filter(candidate => candidate.price === item.price && candidate.id !== item.id)[0] || item;
    inventory = inventory.filter(candidate => candidate.uid !== entry.uid); saveInventory();
    const playerScore = api.random() * 100, botScore = api.random() * 100;
    battleRound = { entry, item, bot, playerScore, botScore: playerScore === botScore ? (botScore + .01) % 100 : botScore, revealed:false };
    battleBusy = true; battleResult = '';
    $('battle-message').textContent = 'Бот сделал ставку. Определяем победителя…';
    renderAllItems();
    battleTimer = setTimeout(() => {
      battleBusy = false; battleRound.revealed = true;
      const won = battleRound.playerScore > battleRound.botScore;
      battleResult = won ? 'won' : 'lost';
      if (won) { inventory.push(entry, {uid:uid(),id:bot.id}); saveInventory(); $('battle-message').textContent = 'Победа! Оба предмета добавлены в инвентарь.'; api.notify('Батл выигран: два предмета твои!'); }
      else { $('battle-message').textContent = 'Vega забрал банк. Попробуй ещё.'; api.notify('Батл проигран', true); }
      renderAllItems();
    }, 2200);
  });

  const symbols = [
    { glyph:'7', weight:1, mult:20, color:'#ffd66e' },
    { glyph:'◆', weight:2, mult:10, color:'#83e8f7' },
    { glyph:'✦', weight:4, mult:6, color:'#b9f28a' },
    { glyph:'♛', weight:6, mult:4, color:'#d0a9ff' },
    { glyph:'♥', weight:9, mult:3, color:'#ff8799' },
    { glyph:'●', weight:12, mult:2, color:'#ffb672' }
  ];
  const paylines = [[0,1,2],[3,4,5],[6,7,8],[0,4,8],[2,4,6]];
  const totalWeight = symbols.reduce((sum,symbol) => sum + symbol.weight, 0);
  function randomSymbol() { let n = api.randomInt(totalWeight); for (const symbol of symbols) { n -= symbol.weight; if (n < 0) return symbol; } return symbols.at(-1); }
  function randomGrid() { return Array.from({length:9}, randomSymbol); }
  function renderSlotGrid(grid, winning = []) { $('slot-grid').innerHTML = grid.map((symbol,index) => `<div class="slot-cell${winning.includes(index) ? ' winning' : ''}" style="--symbol-color:${symbol.color}" aria-label="${symbol.glyph}">${symbol.glyph}</div>`).join(''); }
  renderSlotGrid(randomGrid());
  $('slots-spin').addEventListener('click', () => {
    if (slotsBusy) return;
    const bet = api.getBet('slots'); if (bet === null) return;
    api.spend(bet); slotsBusy = true; slotWins = [];
    $('slots-spin').disabled = true; $('slots-bet').disabled = true;
    document.querySelectorAll('[data-bet="slots"]').forEach(button => button.disabled = true);
    $('slots-state').textContent = 'ВРАЩЕНИЕ'; $('slots-result').textContent = 'Барабаны крутятся…'; $('slots-result').classList.remove('win');
    document.querySelector('.slots-surface').classList.add('spinning');
    slotsInterval = setInterval(() => renderSlotGrid(randomGrid()), 85);
    slotsTimer = setTimeout(() => {
      clearInterval(slotsInterval);
      const grid = randomGrid(); let payout = 0;
      for (const line of paylines) if (grid[line[0]].glyph === grid[line[1]].glyph && grid[line[1]].glyph === grid[line[2]].glyph) { payout += bet * grid[line[0]].mult; slotWins.push(...line); }
      if (payout) api.pay(payout);
      slotsBusy = false;
      document.querySelector('.slots-surface').classList.remove('spinning');
      renderSlotGrid(grid, [...new Set(slotWins)]);
      $('slots-state').textContent = payout ? 'ПОБЕДА' : 'РАУНД ЗАВЕРШЁН';
      const wonLines = Math.floor(slotWins.length / 3);
      const lineWord = wonLines % 10 === 1 && wonLines % 100 !== 11 ? 'линия' : wonLines % 10 >= 2 && wonLines % 10 <= 4 && (wonLines % 100 < 12 || wonLines % 100 > 14) ? 'линии' : 'линий';
      $('slots-result').textContent = payout ? `${wonLines} ${lineWord} · выплата ${api.money(payout)} VC` : 'Пока без комбинации. Следующий спин?';
      $('slots-result').classList.toggle('win', !!payout);
      slotHistory.unshift(payout); slotHistory = slotHistory.slice(0,8);
      $('slots-history-items').innerHTML = slotHistory.map(value => `<b class="${value ? 'win' : ''}">${value ? '+' + api.money(value) : '0'}</b>`).join('');
      $('slots-spin').disabled = false; $('slots-bet').disabled = false;
      document.querySelectorAll('[data-bet="slots"]').forEach(button => button.disabled = false);
      api.notify(payout ? `Слоты: +${api.money(payout - bet)} VC` : 'Слоты: без выигрыша', !payout);
      renderItemGrid();
    }, 1500);
  });

  window.NeonVaultExtras = { busy: () => upgradeBusy || battleBusy || slotsBusy };
  window.addEventListener('neon-balance-change', () => queueMicrotask(renderAllItems));
  renderAllItems();
})();
