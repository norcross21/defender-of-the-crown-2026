import { AMIGA } from './data/amiga.js';
import { sound } from './audio.js';
import {
  MONTHS, UNIT_COSTS, SKILL_LABEL, HERALDRY, CAPTIVE_LADIES,
  createNewGame, getPlayer, getOwnedTerritories, getMonthlyIncome,
  getTotalArmy, getGarrisonForTerritory, getValidConquestTargets,
  checkCampaignEnd, advanceMonth, saveGame, loadGame, clearSave
} from './state.js';
import { EnglandMap } from './map.js';
import { JoustGame } from './joust.js';
import { SwordGame } from './sword.js';
import { SiegeGame } from './siege.js';
import { BattleGame } from './battle.js';

const stage = document.getElementById('stage');
const topMeta = document.getElementById('topMeta');
const btnArt = document.getElementById('btnArt');
const btnMix = document.getElementById('btnMix');
const btnMute = document.getElementById('btnMute');
const btnMenu = document.getElementById('btnMenu');

let state = loadGame() || null;
let artMode = state?.artMode || 'hd';
let activeView = 'title'; // title | select | strategy | action
let mapController = null;
let actionGame = null;
let mapSelectionMode = null; // null | 'conquest' | 'raid' | 'castle' | 'joustLand'
let rafId = 0;
let lastTs = 0;

const fmtUnit = (n, s, p) => `${n} ${n === 1 ? s : p}`;
const fmtArmy = a => `${fmtUnit(a.soldiers, 'Soldier', 'Soldiers')} · ${fmtUnit(a.knights, 'Knight', 'Knights')} · ${fmtUnit(a.catapults, 'Catapult', 'Catapults')}`;

// Preload all 2026 HD oil paintings at boot so modals (Sherwood, Hearth, Gallery) never flash blank!
['title.jpg','joust.jpg','siege.jpg','courtyard.jpg','sherwood.jpg','hearth.jpg','battle.jpg','battle_charge.jpg','coronation.jpg','hero_wilfred.jpg','hero_cedric.jpg','hero_geoffrey.jpg','hero_wolfric.jpg'].forEach(f => {
  const img = new Image(); img.src = `/art/hd/${f}`;
});

function artUrl(hdName, amigaName) {
  return artMode === 'amiga' ? `/art/amiga/${amigaName}` : `/art/hd/${hdName}`;
}

function updateTopBar() {
  const narrow = window.innerWidth <= 680;
  const brand = document.querySelector('.brand');
  if (brand) brand.innerHTML = narrow ? '<span class="crown">♛</span> Defender' : '<span class="crown">♛</span> Defender of the Crown';
  btnArt.textContent = narrow ? (artMode === 'amiga' ? '1986' : '2026 HD') : (artMode === 'amiga' ? 'Art · 1986 Amiga' : 'Art · 2026 HD');
  btnMix.textContent = narrow ? (sound.amigaMix ? 'Amiga' : 'Orch') : (sound.amigaMix ? 'Audio · Amiga' : 'Audio · Orchestra');
  btnMute.textContent = narrow ? (sound.muted ? 'Off' : 'SFX') : (sound.muted ? 'Muted' : 'Sound On');
  if (state && activeView !== 'title' && activeView !== 'select') {
    const p = getPlayer(state);
    const shires = getOwnedTerritories(state, state.heroId).length;
    topMeta.textContent = `${MONTHS[state.month]} ${state.year} · ${p.short} · ${p.gold}g · ${shires}/18 Shires`;
  } else {
    topMeta.textContent = 'England · 1149 AD · Cinemaware 1986 → 2026';
  }
}
window.addEventListener('resize', updateTopBar);

btnArt.onclick = () => {
  sound.init(); sound.playClick();
  artMode = artMode === 'hd' ? 'amiga' : 'hd';
  if (state) { state.artMode = artMode; saveGame(state); }
  if (actionGame) actionGame.artMode = artMode;
  updateTopBar();
  if (activeView === 'title') renderTitle();
  else if (activeView === 'select') renderHeroSelect();
};

btnMix.onclick = () => {
  sound.init(); sound.toggleMix(); sound.playClick();
  updateTopBar();
  const cur = sound.currentTheme;
  if (cur) { sound.stopMusic(); sound.playTheme(cur); }
};

btnMute.onclick = () => {
  sound.init(); sound.setMuted(!sound.muted);
  updateTopBar();
};

btnMenu.onclick = () => {
  sound.init(); sound.playClick();
  stopAction();
  renderTitle();
};

function stopAction() {
  if (actionGame) {
    actionGame.destroy();
    actionGame = null;
  }
  mapSelectionMode = null;
}

function showModal({ title, kicker = 'Chronicle of England', bodyHtml, buttons = [], sceneHd = '', sceneAmiga = '', dark = false, dismissible = false }) {
  closeModal();
  const ctrl = document.getElementById('actCtrl');
  if (ctrl) ctrl.style.display = 'none';
  const bd = document.createElement('div');
  bd.className = 'modal-backdrop' + (sceneHd ? ' has-scene' : '');
  if (sceneHd) {
    bd.style.backgroundImage = `url('${artUrl(sceneHd, sceneAmiga || sceneHd)}')`;
  }
  const card = document.createElement('div');
  card.className = 'modal-card' + (dark ? ' dark' : '');
  card.innerHTML = `
    ${dismissible ? '<button class="modal-close" aria-label="Close">×</button>' : ''}
    <small>${kicker}</small>
    <h2>${title}</h2>
    ${sceneHd ? `<img class="scene-frame" src="${artUrl(sceneHd, sceneAmiga || sceneHd)}" alt="${title}" />` : ''}
    <div class="modal-body">${bodyHtml}</div>
    <div class="btn-row" id="modalBtns"></div>
  `;
  bd.appendChild(card);
  stage.appendChild(bd);

  const xBtn = card.querySelector('.modal-close');
  if (xBtn) xBtn.onclick = () => { sound.playClick(); closeModal(); };

  const row = card.querySelector('#modalBtns');
  buttons.forEach(b => {
    const el = document.createElement('button');
    el.textContent = b.label;
    if (b.cls) el.className = b.cls;
    el.onclick = () => {
      sound.init(); sound.playClick();
      if (b.keepOpen !== true) closeModal();
      if (b.onClick) b.onClick();
    };
    row.appendChild(el);
  });
}

function closeModal() {
  stage.querySelectorAll('.modal-backdrop').forEach(el => el.remove());
}

// ==========================================
// 1. TITLE SCREEN & QUICK-PLAY PRACTICE
// ==========================================
function renderTitle() {
  activeView = 'title';
  mapController = null;
  closeModal();
  stopAction();
  updateTopBar();
  sound.playTheme('intro');

  const saved = loadGame();
  stage.innerHTML = `
    <section class="hero-screen" style="background-image:url('${artUrl('title.jpg', 'splash2.png')}')">
      <div class="hero-inner">
        <div class="title-box">
          <small style="color:#f3cb6c;font-family:system-ui;letter-spacing:.18em;text-transform:uppercase;font-weight:800">
            Cinemaware 1986 · 2026 High-Resolution Rebuild
          </small>
          <h1 class="title-emblem">Defender of<br/>the Crown</h1>
          <div class="title-sub">“King Richard is slain. Unite Saxon England and reclaim the throne.”</div>
          <div class="btn-row">
            <button class="gold" id="btnNew">Begin New Campaign</button>
            ${saved ? `<button id="btnCont">Continue (${MONTHS[saved.month]} ${saved.year})</button>` : ''}
            <button id="btnGallery">1986 vs 2026 Art</button>
          </div>
          <div style="margin-top:20px;padding-top:14px;border-top:1px solid rgba(230,186,92,.28)">
            <small style="color:#d6be8c;font-family:system-ui;letter-spacing:.12em;text-transform:uppercase;display:block;margin-bottom:8px">
              Quick-Play Practice Events
            </small>
            <div class="quick-grid">
              <button class="small" id="qJoust">Joust at Ashby</button>
              <button class="small" id="qSword">Night Castle Raid</button>
              <button class="small" id="qSiege">Catapult Siege</button>
              <button class="small" id="qBattle">Field Battle</button>
            </div>
          </div>
        </div>
      </div>
    </section>
  `;

  stage.querySelector('#btnNew').onclick = () => { sound.init(); sound.playClick(); renderHeroSelect(); };
  if (saved) {
    stage.querySelector('#btnCont').onclick = () => {
      sound.init(); sound.playClick();
      state = saved; state.artMode = artMode;
      renderStrategy();
    };
  }
  stage.querySelector('#btnGallery').onclick = () => { sound.init(); sound.playClick(); openGallery(); };
  stage.querySelector('#qJoust').onclick = () => { sound.init(); launchQuickPractice('joust'); };
  stage.querySelector('#qSword').onclick = () => { sound.init(); launchQuickPractice('sword'); };
  stage.querySelector('#qSiege').onclick = () => { sound.init(); launchQuickPractice('siege'); };
  stage.querySelector('#qBattle').onclick = () => { sound.init(); launchQuickPractice('battle'); };
}

function launchQuickPractice(kind) {
  const demo = createNewGame(0, 1);
  demo.artMode = artMode;
  const p = getPlayer(demo);
  const brian = demo.lords[5];
  if (kind === 'joust') {
    startJoust(p, brian, 'Practice Exhibition · Fame & Glory', res => {
      showModal({
        title: res.won ? 'Victory in the Lists!' : 'Defeat at Ashby',
        kicker: 'Practice Tournament',
        bodyHtml: `<p>${res.message}</p>`,
        sceneHd: 'joust.jpg', sceneAmiga: 'joust.png',
        buttons: [
          { label: 'Joust Again', cls: 'gold', onClick: () => launchQuickPractice('joust') },
          { label: 'Back to Title', onClick: () => renderTitle() }
        ]
      });
    });
  } else if (kind === 'sword') {
    startSwordfight(p, brian, 'Norfolk', false, true, res => {
      showModal({
        title: res.won ? 'Sanctum Breached!' : res.fled ? 'Escaped into the Night' : 'Captured by the Guard',
        kicker: 'Practice Night Raid',
        bodyHtml: `<p>${res.won ? 'You cut down the Norman Captain and freed the captive Saxon lady!' : res.fled ? 'You slipped back over the curtain wall unscathed.' : 'The Norman guards overwhelmed you in the torchlit courtyard.'}</p>`,
        sceneHd: res.won ? 'hearth.jpg' : 'courtyard.jpg', sceneAmiga: res.won ? 'love.png' : 'sword2.png',
        buttons: [
          { label: 'Raid Again', cls: 'gold', onClick: () => launchQuickPractice('sword') },
          { label: 'Back to Title', onClick: () => renderTitle() }
        ]
      });
    });
  } else if (kind === 'siege') {
    startSiege('Norfolk', brian, { soldiers: 35, knights: 5, catapults: 2 }, { soldiers: 26, knights: 4, catapults: 0 }, 100, res => {
      showModal({
        title: res.action === 'storm' ? 'Assault Launched!' : 'Siege Lifted',
        kicker: 'Practice Catapult Siege',
        bodyHtml: `<p>Castle Wall Integrity reduced to <b>${res.wallIntegrity}%</b>. Remaining Norman garrison: <b>${res.garrison.soldiers} Soldiers, ${res.garrison.knights} Knights</b>.</p>`,
        sceneHd: 'siege.jpg', sceneAmiga: 'siege.png',
        buttons: [
          { label: 'Bombard Again', cls: 'gold', onClick: () => launchQuickPractice('siege') },
          { label: 'Back to Title', onClick: () => renderTitle() }
        ]
      });
    });
  } else if (kind === 'battle') {
    startBattle('Yorkshire', p, brian.name, brian.color, brian.leadership,
      { soldiers: 36, knights: 5, catapults: 1 }, { soldiers: 34, knights: 4, catapults: 1 }, 0, false, res => {
        showModal({
          title: res.won ? 'Field Victory!' : res.retreated ? 'Orderly Withdrawal' : 'Defeat on the Field',
          kicker: 'Practice Field Battle',
          bodyHtml: `<p>Your surviving host: <b>${fmtArmy(res.playerArmy)}</b>.</p>`,
          sceneHd: 'battle.jpg', sceneAmiga: 'surprise.png',
          buttons: [
            { label: 'Fight Again', cls: 'gold', onClick: () => launchQuickPractice('battle') },
            { label: 'Back to Title', onClick: () => renderTitle() }
          ]
        });
      });
  }
}

function openGallery() {
  const pairs = [
    ['Title & Crown', 'title.jpg', 'splash2.png'],
    ['Ashby Jousting Lists', 'joust.jpg', 'charge.png'],
    ['Norman Fortress Siege', 'siege.jpg', 'siege.png'],
    ['Midnight Raid Courtyard', 'courtyard.jpg', 'sword2.png'],
    ['Sherwood Forest (Robin Hood)', 'sherwood.jpg', 'sherwood.png'],
    ['Saxon Hearth Chamber', 'hearth.jpg', 'love.png']
  ];
  const html = pairs.map(([name, hd, am]) => `
    <div style="margin-bottom:14px">
      <div style="font-family:system-ui;font-size:11px;font-weight:800;text-transform:uppercase;color:#7a3e1d;margin-bottom:4px">${name}</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
        <img src="/art/hd/${hd}" style="width:100%;aspect-ratio:16/9;object-fit:cover;border:2px solid #754e24;border-radius:2px" />
        <img src="/art/amiga/${am}" style="width:100%;aspect-ratio:16/9;object-fit:cover;image-rendering:pixelated;border:2px solid #754e24;border-radius:2px" />
      </div>
    </div>
  `).join('');
  showModal({
    title: '2026 HD Rebuild vs 1986 Amiga Disks',
    kicker: 'Extracted Directly from Your Amiga ADF Disks',
    dismissible: true,
    bodyHtml: `<p style="font-size:13.5px">Left: our 2026 painterly oil rebuild. Right: authentic 32-color 5-bitplane plates decoded directly from <code>Defender1</code> &amp; <code>Defender2</code> ADF images. Toggle anytime via <b>Art</b> in the top bar!</p>${html}`,
    buttons: [{ label: 'Close Gallery', cls: 'gold' }]
  });
}

// ==========================================
// 2. SAXON HERO SELECTION
// ==========================================
let selectedHero = 0;
let selectedDiff = 1;

function renderHeroSelect() {
  activeView = 'select';
  updateTopBar();
  sound.playTheme('intro');

  const saxons = [0, 2, 1, 3]; // Wilfred, Cedric, Geoffrey, Wolfric (matching 1986 char.scene order!)
  const cards = saxons.map(id => {
    const l = AMIGA.lords[id];
    const h = HERALDRY[id];
    const sw = id === 2 ? Math.max(4, l.swordplay) : l.swordplay;
    const fmt = v => {
      const lbl = SKILL_LABEL(v);
      return `<span class="${lbl === 'Strong' ? 'stat-strong' : lbl === 'Good' ? 'stat-good' : ''}">${lbl}</span>`;
    };
    return `
      <div class="lord-card ${selectedHero === id ? 'selected' : ''}" data-hero="${id}">
        <img class="lord-portrait" src="/art/hd/${h.portrait}" onerror="this.src='/art/amiga/char.png'" alt="${l.name}" />
        <h3>${l.name}</h3>
        <div class="lord-motto">“${h.motto}”</div>
        <div class="stat-line"><span>Leadership</span>${fmt(l.leadership)}</div>
        <div class="stat-line"><span>Jousting</span>${fmt(l.jousting)}</div>
        <div class="stat-line"><span>Swordplay</span>${fmt(sw)}</div>
      </div>
    `;
  }).join('');

  stage.innerHTML = `
    <section class="hero-screen" style="background-image:url('${artUrl('title.jpg', 'char.png')}')">
      <div class="hero-inner">
        <small style="color:#f5cb66;font-family:system-ui;letter-spacing:.16em;text-transform:uppercase;font-weight:800">
          England · March 1149 AD
        </small>
        <h2 style="font-size:clamp(26px,4vw,42px);margin:6px 0 6px;color:#fff0cc;text-shadow:0 3px 12px #000">
          Choose Your Saxon Champion
        </h2>
        <div class="lord-grid">${cards}</div>
        <div class="btn-row" style="margin-top:8px">
          <button class="small ${selectedDiff === 0 ? 'gold' : ''}" data-diff="0">Squire (Easy)</button>
          <button class="small ${selectedDiff === 1 ? 'gold' : ''}" data-diff="1">Knight (Classic)</button>
          <button class="small ${selectedDiff === 2 ? 'gold' : ''}" data-diff="2">Lord of the Realm (Hard)</button>
        </div>
        <div class="btn-row">
          <button class="gold" id="btnStartCamp">Claim Your Stronghold in Cumbria</button>
          <button id="btnBackTitle">Back to Title</button>
        </div>
      </div>
    </section>
  `;

  stage.querySelectorAll('.lord-card').forEach(el => {
    el.onclick = () => {
      sound.init(); sound.playClick();
      selectedHero = Number(el.dataset.hero);
      renderHeroSelect();
    };
  });
  stage.querySelectorAll('[data-diff]').forEach(el => {
    el.onclick = () => {
      sound.init(); sound.playClick();
      selectedDiff = Number(el.dataset.diff);
      renderHeroSelect();
    };
  });
  stage.querySelector('#btnStartCamp').onclick = () => {
    sound.init(); sound.playHorn([62, 69, 74]);
    state = createNewGame(selectedHero, selectedDiff);
    state.artMode = artMode;
    saveGame(state);
    renderStrategy();
  };
  stage.querySelector('#btnBackTitle').onclick = () => { sound.playClick(); renderTitle(); };
}

// ==========================================
// 3. GRAND STRATEGY MAP VIEW
// ==========================================
function renderStrategy() {
  activeView = 'strategy';
  stopAction();
  updateTopBar();
  sound.playTheme('map');

  const p = getPlayer(state);
  const owned = getOwnedTerritories(state, state.heroId);
  const income = getMonthlyIncome(state, state.heroId);
  const campCount = getTotalArmy(p.campaignArmy);
  const campLoc = state.territories[p.campaignArmy.location].name;

  stage.innerHTML = `
    <div class="strategy-wrap">
      <div class="map-pane">
        <canvas id="mapCanvas" width="960" height="760"></canvas>
      </div>
      <aside class="sidebar">
        <div class="lord-header">
          <img src="/art/hd/${p.portrait}" onerror="this.src='/art/amiga/char.png'" alt="${p.name}" />
          <div>
            <small>${MONTHS[state.month]} ${state.year} · ${p.banner}</small>
            <h2>${p.name}</h2>
          </div>
        </div>
        <div class="kpi-grid">
          <div class="kpi"><b>${p.gold}g</b><span>Treasury</span></div>
          <div class="kpi"><b>+${income}g</b><span>Monthly Tax</span></div>
          <div class="kpi"><b>${owned.length}/18</b><span>Shires Held</span></div>
        </div>
        <div class="army-box">
          <b>Home Castle (${state.territories[p.homeTerritory].name}):</b>
          ${fmtArmy(p.homeArmy)}<br/>
          <b>Campaign Army (${campLoc}):</b>
          ${campCount ? fmtArmy(p.campaignArmy) : '<i>Not yet mustered</i>'}
          ${state.robinRaidBoost ? '<br/><span style="color:#1b6127;font-weight:700">★ Robin’s Men Ready for Next Raid</span>' : ''}
          ${state.robinBattleBoost ? '<br/><span style="color:#1b6127;font-weight:700">★ Sherwood Archers Ready for Next Battle</span>' : ''}
        </div>

        <div class="orders-title">Your Orders, My Lord?</div>
        <div class="orders-grid">
          <button class="gold" id="ordConquest">Seek Conquest</button>
          <button id="ordBuild">Build Army</button>
          <button id="ordRaid">Go Raiding</button>
          <button id="ordTour">Tournament (${UNIT_COSTS.tournament}g)</button>
          <button id="ordRobin">Sherwood (${state.robinFavors})</button>
          <button id="ordRealm">Realm Ledger</button>
          <button class="crimson wide" id="ordEndMonth">Advance to Next Month →</button>
        </div>

        <div class="orders-title" style="margin-top:12px">Royal Chronicle</div>
        <div class="chronicle">
          ${state.chronicle.map(line => `<p>${line}</p>`).join('')}
        </div>
      </aside>
    </div>
  `;

  const cv = stage.querySelector('#mapCanvas');
  mapController = new EnglandMap(cv, onTerritoryClicked, () => {});

  stage.querySelector('#ordConquest').onclick = () => { sound.init(); sound.playClick(); openCampaignOrders(); };
  stage.querySelector('#ordBuild').onclick = () => { sound.init(); sound.playClick(); openBuildArmy(); };
  stage.querySelector('#ordRaid').onclick = () => { sound.init(); sound.playClick(); beginRaidSelection(); };
  stage.querySelector('#ordTour').onclick = () => { sound.init(); sound.playClick(); openTournamentSetup(null); };
  stage.querySelector('#ordRobin').onclick = () => { sound.init(); sound.playClick(); openSherwood(); };
  stage.querySelector('#ordRealm').onclick = () => { sound.init(); sound.playClick(); openRealmLedger(); };
  stage.querySelector('#ordEndMonth').onclick = () => { sound.init(); sound.playClick(); endPlayerTurn(); };
}

function refreshSidebar() {
  if (activeView === 'strategy') renderStrategy();
}

function logEvent(msg) {
  state.chronicle.unshift(msg);
  state.chronicle = state.chronicle.slice(0, 32);
  saveGame(state);
}

// --- MAP SELECTION HANDLER ---
function onTerritoryClicked(terrId) {
  sound.init(); sound.playClick();
  state.selectedTerritory = terrId;
  const t = state.territories[terrId];
  const p = getPlayer(state);

  if (mapSelectionMode === 'castle') {
    if (t.owner !== state.heroId) {
      showToast('You must select a territory of your own!'); return;
    }
    if (t.castle) {
      showToast('That shire already has a fortress!'); return;
    }
    p.gold -= UNIT_COSTS.castle;
    t.castle = true;
    t.wallIntegrity = 100;
    sound.playGold();
    logEvent(`Erected a mighty stone fortress in ${t.name} for ${UNIT_COSTS.castle} gold.`);
    mapSelectionMode = null;
    mapController?.setHighlights([], '');
    refreshSidebar();
    return;
  }

  if (mapSelectionMode === 'raid') {
    if (!t.castle || t.owner === null || t.owner === state.heroId) {
      showToast('Select an enemy lord’s castle to raid!'); return;
    }
    mapSelectionMode = null;
    mapController?.setHighlights([], '');
    const targetLord = state.lords[t.owner];
    const hasLady = targetLord.captiveLady && targetLord.homeTerritory === t.id;
    const robinHelp = state.robinRaidBoost;
    state.robinRaidBoost = false;
    startSwordfight(p, targetLord, t.name, robinHelp, hasLady, res => handleRaidOutcome(targetLord, t, hasLady, res));
    return;
  }

  if (mapSelectionMode === 'conquest') {
    const valid = getValidConquestTargets(state);
    if (!valid.includes(terrId)) {
      showToast('You can move your campaign army into neighboring territories only!'); return;
    }
    mapSelectionMode = null;
    mapController?.setHighlights([], '');

    // Returning home merges campaign army back into Home Garrison
    if (terrId === p.homeTerritory) {
      p.homeArmy.soldiers += p.campaignArmy.soldiers;
      p.homeArmy.knights += p.campaignArmy.knights;
      p.homeArmy.catapults += p.campaignArmy.catapults;
      p.campaignArmy = { soldiers: 0, knights: 0, catapults: 0, location: p.homeTerritory };
      logEvent('Campaign army returned safely to your home stronghold.');
      endPlayerTurn();
      return;
    }

    // Marching into another of your own shires
    if (t.owner === state.heroId) {
      p.campaignArmy.location = terrId;
      logEvent(`Campaign army marched to ${t.name}.`);
      endPlayerTurn();
      return;
    }

    // Enemy Castle -> Requires at least 1 Catapult!
    if (t.castle) {
      if (p.campaignArmy.catapults <= 0) {
        showModal({
          title: 'Catapults Required!',
          kicker: 'Siege Warfare',
          bodyHtml: `<p><b>You need catapults to attack castles!</b> Recruit a Catapult (15g) in <b>Build Army</b> and assign it to your Campaign Army before laying siege to ${t.name} Castle.</p>`,
          buttons: [{ label: 'Understood', cls: 'gold' }]
        });
        return;
      }
      const defLord = state.lords[t.owner];
      const gar = getGarrisonForTerritory(state, terrId);
      startSiege(t.name, defLord, p.campaignArmy, gar, t.wallIntegrity, siegeRes => {
        t.wallIntegrity = siegeRes.wallIntegrity;
        if (siegeRes.action === 'retreat') {
          logEvent(`Lifted the siege of ${t.name} Castle (walls at ${t.wallIntegrity}%).`);
          endPlayerTurn();
          return;
        }
        // Storm the castle walls in a Field Battle!
        const boost = state.robinBattleBoost;
        state.robinBattleBoost = false;
        startBattle(t.name, p, defLord.name, defLord.color, defLord.leadership,
          p.campaignArmy, siegeRes.garrison, t.wallIntegrity, boost, bRes => handleConquestOutcome(t, defLord, true, bRes));
      });
      return;
    }

    // Unclaimed territory with light militia OR Rival field territory
    const gar = getGarrisonForTerritory(state, terrId);
    const enemyLord = t.owner !== null ? state.lords[t.owner] : null;
    if (t.owner === null && getTotalArmy(p.campaignArmy) >= gar.soldiers * 1.5) {
      // Swift bloodless conquest of unclaimed shire!
      t.owner = state.heroId;
      p.campaignArmy.location = terrId;
      p.campaignArmy.soldiers = Math.max(1, p.campaignArmy.soldiers - Math.max(1, Math.floor(t.vassals * 0.4)));
      sound.playHorn([62, 69, 74]);
      logEvent(`Claimed ${t.name} for the Saxon banner! (+${t.income} gold/month)`);
      endPlayerTurn();
      return;
    }

    const boost = state.robinBattleBoost;
    state.robinBattleBoost = false;
    startBattle(
      t.name, p,
      enemyLord ? enemyLord.name : `${t.name} Levy`,
      enemyLord ? enemyLord.color : '#6e5638',
      enemyLord ? enemyLord.leadership : 4,
      p.campaignArmy, gar, 0, boost,
      bRes => handleConquestOutcome(t, enemyLord, false, bRes)
    );
  }
}

function showToast(msg) {
  showModal({
    title: 'Royal Herald',
    kicker: 'Notice',
    bodyHtml: `<p>${msg}</p>`,
    buttons: [{ label: 'Continue', cls: 'gold' }]
  });
}

// --- BUILD ARMY & CASTLES ---
function openBuildArmy() {
  const p = getPlayer(state);
  const renderShop = () => {
    const unfortified = getOwnedTerritories(state, state.heroId).filter(t => !t.castle);
    const canCastle = p.gold >= UNIT_COSTS.castle && unfortified.length > 0;
    const castleHint = unfortified.length === 0 ? 'All owned shires already have castles' : p.gold < UNIT_COSTS.castle ? 'Requires 20 gold' : `Fortify ${unfortified.map(t => t.name).slice(0, 2).join(' or ')}`;
    showModal({
      title: 'Buy Items For Your Army',
      kicker: `Treasury: ${p.gold} Gold · Home Castle (${state.territories[p.homeTerritory].name})`,
      dismissible: true,
      bodyHtml: `
        <div class="shop-row">
          <div><b>Soldiers</b> (${UNIT_COSTS.soldiers}g) · Home: <b>${p.homeArmy.soldiers}</b></div>
          <div class="qty">
            <button class="small gold" id="buyS1">+1 (1g)</button>
            <button class="small gold" id="buyS5">+5 (5g)</button>
            <button class="small gold" id="buyS10">+10 (10g)</button>
          </div>
        </div>
        <div class="shop-row">
          <div><b>Knights</b> (${UNIT_COSTS.knights}g) · Home: <b>${p.homeArmy.knights}</b></div>
          <div class="qty">
            <button class="small gold" id="buyK1">+1 (8g)</button>
          </div>
        </div>
        <div class="shop-row">
          <div><b>Catapults</b> (${UNIT_COSTS.catapults}g) · Home: <b>${p.homeArmy.catapults}</b></div>
          <div class="qty">
            <button class="small gold" id="buyC1">+1 (15g)</button>
          </div>
        </div>
        <div class="shop-row">
          <div><b>Build Stone Castle</b> (${UNIT_COSTS.castle}g)<br/><small style="color:#6e4a25;font-weight:600">${castleHint}</small></div>
          <div class="qty">
            <button class="small gold" id="buyFort" ${canCastle ? '' : 'disabled'}>Build (20g)</button>
          </div>
        </div>
      `,
      buttons: [
        { label: 'Muster Campaign Army →', cls: 'gold', onClick: () => openCampaignOrders() },
        { label: 'Done', onClick: () => { saveGame(state); refreshSidebar(); } }
      ]
    });

    const buy = (unit, qty, cost) => {
      if (p.gold < cost) return;
      p.gold -= cost; p.homeArmy[unit] += qty;
      sound.playGold(); saveGame(state); renderShop();
    };
    stage.querySelector('#buyS1').onclick = () => buy('soldiers', 1, 1);
    stage.querySelector('#buyS5').onclick = () => buy('soldiers', 5, 5);
    stage.querySelector('#buyS10').onclick = () => buy('soldiers', 10, 10);
    stage.querySelector('#buyK1').onclick = () => buy('knights', 1, 8);
    stage.querySelector('#buyC1').onclick = () => buy('catapults', 1, 15);
    const bf = stage.querySelector('#buyFort');
    if (bf && canCastle) {
      bf.onclick = () => {
        closeModal();
        const eligible = getOwnedTerritories(state, state.heroId).filter(t => !t.castle).map(t => t.id);
        mapSelectionMode = 'castle';
        mapController?.setHighlights(eligible, 'Click one of your highlighted shires to erect a new Castle (20g)');
      };
    }
  };
  renderShop();
}

// --- CAMPAIGN ARMY DEPLOYMENT & MARCH ---
function openCampaignOrders() {
  const p = getPlayer(state);
  const atHome = p.campaignArmy.location === p.homeTerritory || getTotalArmy(p.campaignArmy) === 0;
  if (atHome) p.campaignArmy.location = p.homeTerritory;

  const renderMuster = () => {
    const canMarch = getTotalArmy(p.campaignArmy) > 0;
    showModal({
      title: 'Campaign Army Orders',
      kicker: `Current Location: ${state.territories[p.campaignArmy.location].name}`,
      bodyHtml: atHome ? `
        <p style="font-size:13.5px">Transfer men between your Home Castle garrison and your Campaign Army, then send them forth to conquer neighboring shires!</p>
        <div class="shop-row">
          <div><b>Soldiers</b> · Home: <b>${p.homeArmy.soldiers}</b> | Campaign: <b>${p.campaignArmy.soldiers}</b></div>
          <div class="qty">
            <button class="small" id="mSOut">+5 →</button>
            <button class="small" id="mSAll">All →</button>
            <button class="small" id="mSIn">← −5</button>
          </div>
        </div>
        <div class="shop-row">
          <div><b>Knights</b> · Home: <b>${p.homeArmy.knights}</b> | Campaign: <b>${p.campaignArmy.knights}</b></div>
          <div class="qty">
            <button class="small" id="mKOut">+1 →</button>
            <button class="small" id="mKIn">← −1</button>
          </div>
        </div>
        <div class="shop-row">
          <div><b>Catapults</b> · Home: <b>${p.homeArmy.catapults}</b> | Campaign: <b>${p.campaignArmy.catapults}</b></div>
          <div class="qty">
            <button class="small" id="mCOut">+1 →</button>
            <button class="small" id="mCIn">← −1</button>
          </div>
        </div>
      ` : `
        <p>Your Campaign Army is encamped in <b>${state.territories[p.campaignArmy.location].name}</b> with <b>${p.campaignArmy.soldiers} Soldiers, ${p.campaignArmy.knights} Knights, and ${p.campaignArmy.catapults} Catapults</b>.</p>
        <p style="font-size:13.5px">March into any adjacent shire to claim lands, fight battles, lay siege to Norman fortresses, or return home to reinforce.</p>
      `,
      buttons: [
        ...(canMarch ? [{
          label: 'Send Forth Campaign Army →',
          cls: 'gold',
          onClick: () => {
            saveGame(state);
            refreshSidebar();
            const targets = getValidConquestTargets(state);
            mapSelectionMode = 'conquest';
            mapController?.setHighlights(targets, 'Select a glowing neighboring territory to march or attack!');
          }
        }] : []),
        { label: 'Back to Map', onClick: () => { saveGame(state); refreshSidebar(); } }
      ]
    });

    if (atHome) {
      const move = (u, delta) => {
        if (delta > 0) {
          const take = Math.min(p.homeArmy[u], delta);
          p.homeArmy[u] -= take; p.campaignArmy[u] += take;
        } else {
          const ret = Math.min(p.campaignArmy[u], -delta);
          p.campaignArmy[u] -= ret; p.homeArmy[u] += ret;
        }
        sound.playClick(); renderMuster();
      };
      stage.querySelector('#mSOut').onclick = () => move('soldiers', 5);
      stage.querySelector('#mSAll').onclick = () => move('soldiers', Math.max(0, p.homeArmy.soldiers - 4));
      stage.querySelector('#mSIn').onclick = () => move('soldiers', -5);
      stage.querySelector('#mKOut').onclick = () => move('knights', 1);
      stage.querySelector('#mKIn').onclick = () => move('knights', -1);
      stage.querySelector('#mCOut').onclick = () => move('catapults', 1);
      stage.querySelector('#mCIn').onclick = () => move('catapults', -1);
    }
  };
  renderMuster();
}

function handleConquestOutcome(terr, enemyLord, wasSiege, res) {
  const p = getPlayer(state);
  p.campaignArmy = { ...res.playerArmy, location: p.campaignArmy.location };

  if (res.won) {
    state.stats.battlesWon++;
    if (wasSiege) state.stats.siegesWon++;
    terr.owner = state.heroId;
    terr.wallIntegrity = 100;
    p.campaignArmy.location = terr.id;
    let extra = '';

    // Did we capture a rival lord's Home Castle? Eliminate them & seize their entire realm + treasury!
    if (enemyLord && terr.homeCastleOf === enemyLord.id) {
      const loot = enemyLord.gold;
      p.gold += loot;
      state.stats.goldPlundered += loot;
      enemyLord.alive = false;
      enemyLord.gold = 0;
      terr.homeCastleOf = null;
      // Their remaining lands turn unclaimed/yours!
      for (const ot of state.territories) {
        if (ot.owner === enemyLord.id) ot.owner = state.heroId;
      }
      extra = ` <b>${enemyLord.name} has fallen!</b> You claim his treasury (+${loot}g) and all his shires!`;
      if (enemyLord.captiveLady) {
        const lady = CAPTIVE_LADIES.find(l => l.id === enemyLord.captiveLady);
        enemyLord.captiveLady = null;
        if (lady) {
          state.rescuedLadies.push(lady.id);
          state.stats.ladiesRescued++;
          p.gold += lady.bonusGold;
          extra += ` You also liberated ${lady.name} (+${lady.bonusGold}g)!`;
        }
      }
    } else if (enemyLord && enemyLord.campaignArmy.location === terr.id) {
      enemyLord.campaignArmy = { soldiers: 0, knights: 0, catapults: 0, location: enemyLord.homeTerritory };
    }

    if (getTotalArmy(p.campaignArmy) <= 0) {
      p.campaignArmy.location = p.homeTerritory;
    }

    logEvent(`Victory! Conquered ${terr.name}.${extra.replace(/<[^>]+>/g, '')}`);
    const endCheck = checkCampaignEnd(state);
    if (endCheck.ended) {
      renderEnding(endCheck);
      return;
    }
    showModal({
      title: `Victory at ${terr.name}!`,
      kicker: wasSiege ? 'Fortress Captured' : 'Territory Conquered',
      bodyHtml: `<p>${terr.name} now flies your Saxon banner (+${terr.income}g/month).${extra}</p><p>Surviving Campaign Army: <b>${fmtArmy(p.campaignArmy)}</b>.</p>`,
      sceneHd: wasSiege ? 'siege.jpg' : 'battle.jpg', sceneAmiga: wasSiege ? 'siege.png' : 'surprise.png',
      buttons: [{ label: 'Continue Campaign', cls: 'gold', onClick: () => endPlayerTurn() }]
    });
  } else {
    // Lost or retreated -> survivors fall back home
    p.homeArmy.soldiers += p.campaignArmy.soldiers;
    p.homeArmy.knights += p.campaignArmy.knights;
    p.homeArmy.catapults += p.campaignArmy.catapults;
    p.campaignArmy = { soldiers: 0, knights: 0, catapults: 0, location: p.homeTerritory };
    if (enemyLord && terr.homeCastleOf === enemyLord.id) {
      enemyLord.homeArmy = { ...res.enemyArmy };
    }
    logEvent(res.retreated ? `Withdrew from ${terr.name} back to your stronghold.` : `Army defeated at ${terr.name}.`);
    showModal({
      title: res.retreated ? 'Orderly Retreat' : 'Battle Lost',
      kicker: terr.name,
      bodyHtml: `<p>${res.retreated ? 'Your surviving men retreated safely to your home castle.' : 'Your campaign host was shattered and the survivors returned home.'}</p>`,
      buttons: [{ label: 'Return to Map', cls: 'gold', onClick: () => endPlayerTurn() }]
    });
  }
}

// --- RAIDING & RESCUE ---
function beginRaidSelection() {
  const targets = state.territories.filter(t => t.castle && t.owner !== null && t.owner !== state.heroId).map(t => t.id);
  if (!targets.length) { showToast('No enemy castles remain to raid!'); return; }
  mapSelectionMode = 'raid';
  mapController?.setHighlights(targets, 'Select an enemy castle to infiltrate under cover of darkness!');
}

function handleRaidOutcome(targetLord, terr, hasLady, res) {
  const p = getPlayer(state);
  if (res.won) {
    state.stats.raidsWon++;
    if (hasLady && targetLord.captiveLady) {
      const lady = CAPTIVE_LADIES.find(l => l.id === targetLord.captiveLady) || CAPTIVE_LADIES[0];
      targetLord.captiveLady = null;
      state.rescuedLadies.push(lady.id);
      state.stats.ladiesRescued++;
      p.gold += lady.bonusGold;
      p.leadership = Math.min(10, p.leadership + 1);
      sound.playTheme('love');
      logEvent(`Rescued ${lady.name} from ${terr.name} Castle! (+${lady.bonusGold}g & +1 Leadership)`);
      showModal({
        title: `${lady.name} Rescued!`,
        kicker: 'The Inner Sanctum · Romance & Honour',
        sceneHd: 'hearth.jpg', sceneAmiga: 'love.png',
        bodyHtml: `<p>${lady.quote}</p><p><b>Rewards:</b> +${lady.bonusGold} Gold dowry &amp; Leadership raised to <b>${SKILL_LABEL(p.leadership)}</b>!</p>`,
        buttons: [{ label: 'Return to Map', cls: 'gold', onClick: () => endPlayerTurn() }]
      });
      return;
    }

    const loot = Math.max(8, Math.floor(targetLord.gold * 0.55));
    targetLord.gold = Math.max(0, targetLord.gold - loot);
    p.gold += loot;
    state.stats.goldPlundered += loot;
    sound.playGold();
    logEvent(`Raided ${terr.name} Castle by night and plundered ${loot} gold from ${targetLord.name}!`);
    showModal({
      title: 'Daring Night Plunder!',
      kicker: `${terr.name} Castle`,
      sceneHd: 'courtyard.jpg', sceneAmiga: 'sword2.png',
      bodyHtml: `<p>You cut down the castle captain, burst into ${targetLord.name}’s vault, and escape into the moonlit hills with <b>${loot} gold</b>!</p>`,
      buttons: [{ label: 'Return to Map', cls: 'gold', onClick: () => endPlayerTurn() }]
    });
  } else if (res.captured) {
    const ransom = Math.min(p.gold, Math.max(5, Math.floor(p.gold * 0.45)));
    p.gold -= ransom;
    targetLord.gold += ransom;
    logEvent(`Captured raiding ${terr.name} Castle; paid ${ransom} gold ransom to ${targetLord.name}.`);
    showModal({
      title: 'Captured & Ransomed!',
      kicker: `${terr.name} Dungeons`,
      bodyHtml: `<p>You fought valiantly, but the Norman watch overwhelmed you. You must pay <b>${ransom} gold</b> to ${targetLord.name} to secure your release.</p>`,
      buttons: [{ label: 'Pay Ransom', cls: 'gold', onClick: () => endPlayerTurn() }]
    });
  } else {
    logEvent(`Retreated from the night raid on ${terr.name} Castle.`);
    renderStrategy();
  }
}

// --- TOURNAMENT AT ASHBY-DE-LA-ZOUCHE ---
function openTournamentSetup(hostId) {
  const p = getPlayer(state);
  if (hostId === null) {
    if (p.gold < UNIT_COSTS.tournament) {
      showToast(`You don't have enough treasure (${UNIT_COSTS.tournament}g) to host a tournament at Ashby!`);
      return;
    }
    if (state.turn - state.lastTournamentTurn < 2) {
      showToast('The lords have just returned from the last tournament. Wait a month.');
      return;
    }
  }

  const rivals = state.activeLordIds.filter(id => id !== state.heroId && state.lords[id].alive).map(id => state.lords[id]);
  if (!rivals.length) return;
  let chosenId = hostId && state.lords[hostId]?.alive ? hostId : rivals[0].id;
  let stakes = 'fame'; // fame | land
  let targetShireId = null;

  const renderSetup = () => {
    const opp = state.lords[chosenId];
    const oppSpares = getOwnedTerritories(state, opp.id).filter(t => t.homeCastleOf !== opp.id);
    const mySpares = getOwnedTerritories(state, state.heroId).filter(t => t.homeCastleOf !== state.heroId);
    const canLand = oppSpares.length > 0 && mySpares.length > 0;
    if (!canLand) stakes = 'fame';
    if (canLand && (!targetShireId || !oppSpares.some(t => t.id === targetShireId))) {
      targetShireId = oppSpares[0].id;
    }

    showModal({
      title: 'Tournament at Ashby-de-la-Zouche',
      kicker: hostId !== null ? `${state.lords[hostId].name} Calls the Realm to Arms` : 'Host a Grand Passage of Arms (5g)',
      sceneHd: 'joust.jpg', sceneAmiga: 'joust.png',
      bodyHtml: `
        <p style="font-size:14px">Knights, nobles, and peasants pack the wooden galleries of Ashby. Choose your opponent and your stakes!</p>
        <div class="orders-title">Select Opponent</div>
        <div class="btn-row" style="margin:6px 0 12px">
          ${rivals.map(r => `<button class="small ${r.id === chosenId ? 'gold' : ''}" data-opp="${r.id}">${r.short} (${SKILL_LABEL(r.jousting)})</button>`).join('')}
        </div>
        <div class="orders-title">Select Stakes</div>
        <div class="btn-row" style="margin:6px 0 10px">
          <button class="small ${stakes === 'fame' ? 'gold' : ''}" id="stFame">Joust for Fame (+12g &amp; Leadership)</button>
          <button class="small ${stakes === 'land' ? 'gold' : ''}" id="stLand" ${canLand ? '' : 'disabled'}>Joust for Land ${canLand ? `(${state.territories[targetShireId].name})` : '(Need spare shires)'}</button>
        </div>
      `,
      buttons: [
        {
          label: 'Ride Into the Lists! →',
          cls: 'gold',
          onClick: () => {
            if (hostId === null) p.gold -= UNIT_COSTS.tournament;
            state.lastTournamentTurn = state.turn;
            const stakeLabel = stakes === 'land'
              ? `Territory of ${state.territories[targetShireId].name}`
              : 'Champion’s Purse & Royal Fame';
            startJoust(p, opp, stakeLabel, res => handleJoustOutcome(opp, stakes, targetShireId, mySpares[0]?.id, res));
          }
        },
        { label: hostId !== null ? 'Decline' : 'Cancel' }
      ]
    });

    stage.querySelectorAll('[data-opp]').forEach(b => {
      b.onclick = () => { sound.playClick(); chosenId = Number(b.dataset.opp); renderSetup(); };
    });
    stage.querySelector('#stFame').onclick = () => { sound.playClick(); stakes = 'fame'; renderSetup(); };
    const sl = stage.querySelector('#stLand');
    if (sl && canLand) sl.onclick = () => { sound.playClick(); stakes = 'land'; renderSetup(); };
  };
  renderSetup();
}

function handleJoustOutcome(opp, stakes, oppShireId, myShireId, res) {
  const p = getPlayer(state);
  if (res.result === 'disgraced') {
    // Authentic 1986 horse-kill banishment penalty: lose spare non-home lands!
    let lost = 0;
    for (const t of getOwnedTerritories(state, state.heroId)) {
      if (t.homeCastleOf !== state.heroId) { t.owner = null; lost++; }
    }
    logEvent(`DISGRACED AT ASHBY! Struck ${opp.name}'s charger and lost ${lost} spare shires!`);
    showModal({
      title: 'Banished in Disgrace!',
      kicker: 'Chivalry Broken',
      bodyHtml: `<p>It is a black day for those who bear your name. Having killed a knight’s horse in the lists, you are banished from Ashby and stripped of ${lost} outer shires.</p>`,
      buttons: [{ label: 'Return in Shame', cls: 'crimson', onClick: () => endPlayerTurn() }]
    });
    return;
  }

  if (res.won) {
    state.stats.joustsWon++;
    if (stakes === 'land' && oppShireId != null) {
      const t = state.territories[oppShireId];
      t.owner = state.heroId;
      logEvent(`Champion of Ashby! Unhorsed ${opp.name} and won ${t.name}!`);
    } else {
      p.gold += 14;
      p.fame += 6;
      if (p.leadership < 10) p.leadership++;
      sound.playGold();
      logEvent(`Champion of Ashby! Unhorsed ${opp.name} for +14 gold and heightened renown!`);
    }
    const endCheck = checkCampaignEnd(state);
    if (endCheck.ended) { renderEnding(endCheck); return; }
    showModal({
      title: 'Champion of Ashby-de-la-Zouche!',
      kicker: 'Passage of Arms',
      sceneHd: 'joust.jpg', sceneAmiga: 'joust.png',
      bodyHtml: `<p>${res.message}</p><p>${stakes === 'land' ? `<b>${state.territories[oppShireId].name}</b> now pledges allegiance to your banner!` : 'You claim the Champion’s purse (+14g) and your renown grows across England!'}</p>`,
      buttons: [{ label: 'Return to Map', cls: 'gold', onClick: () => endPlayerTurn() }]
    });
  } else {
    if (stakes === 'land' && myShireId != null) {
      state.territories[myShireId].owner = opp.id;
      logEvent(`Defeated at Ashby by ${opp.name}; forfeited ${state.territories[myShireId].name}.`);
    } else {
      logEvent(`Besting eluded you at Ashby against ${opp.name}.`);
    }
    showModal({
      title: 'Defeat in the Lists',
      kicker: 'Ashby-de-la-Zouche',
      bodyHtml: `<p>${res.message}</p>${stakes === 'land' && myShireId != null ? `<p><b>${state.territories[myShireId].name}</b> passes to ${opp.name}.</p>` : ''}`,
      buttons: [{ label: 'Return to Map', cls: 'gold', onClick: () => endPlayerTurn() }]
    });
  }
}

// --- SHERWOOD FOREST (ROBIN OF LOCKSLEY) ---
function openSherwood() {
  sound.playTheme('robin');
  const rem = state.robinFavors;
  showModal({
    title: 'Robin of Locksley · Sherwood Forest',
    kicker: `Outlaw Ally · ${rem} Favors Remaining`,
    sceneHd: 'sherwood.jpg', sceneAmiga: 'sherwood.png',
    bodyHtml: rem > 0 ? `
      <p>“Welcome to the greenwood, old friend. My Merry Men watch every Norman road from York to London. How may Sherwood serve the true Saxon cause?”</p>
      <p style="font-size:13.5px">Choose one favor (you have <b>${rem}</b> left this campaign):</p>
    ` : `<p>“My archers are stretched thin across the shires, my lord—I have already given all the aid Sherwood can spare. May your blade stay true!”</p>`,
    buttons: rem > 0 ? [
      {
        label: 'Aid My Next Night Raid',
        cls: 'gold',
        onClick: () => {
          state.robinFavors--; state.robinRaidBoost = true;
          logEvent('Robin of Locksley pledged Merry Men to distract the watch on your next night raid!');
          sound.playTheme('map'); refreshSidebar();
        }
      },
      {
        label: 'Send Archers to Next Battle',
        cls: 'gold',
        onClick: () => {
          state.robinFavors--; state.robinBattleBoost = true;
          logEvent('Robin of Locksley’s bowmen will flank the enemy in your next battle!');
          sound.playTheme('map'); refreshSidebar();
        }
      },
      { label: 'Leave the Greenwood', onClick: () => sound.playTheme('map') }
    ] : [{ label: 'Return to Map', cls: 'gold', onClick: () => sound.playTheme('map') }]
  });
}

// --- REALM LEDGER ---
function openRealmLedger() {
  const rows = state.activeLordIds.map(id => {
    const l = state.lords[id];
    const shires = getOwnedTerritories(state, id).length;
    const inc = getMonthlyIncome(state, id);
    const lady = l.captiveLady ? ' ♥ Captive' : '';
    return `
      <tr>
        <td><span class="swatch" style="background:${l.color}"></span><b>${l.name}</b>${id === state.heroId ? ' ★' : ''}${!l.alive ? ' †' : ''}${lady}</td>
        <td>${l.faction === 'norman' ? 'Norman' : 'Saxon'}</td>
        <td>${shires}</td>
        <td>${l.alive ? inc + 'g' : '—'}</td>
        <td>${l.alive ? l.gold + 'g' : 'Fallen'}</td>
      </tr>
    `;
  }).join('');

  showModal({
    title: 'Lords of the Realm',
    kicker: `${MONTHS[state.month]} ${state.year}`,
    dismissible: true,
    bodyHtml: `
      <table class="realm-table">
        <thead><tr><th>Lord</th><th>House</th><th>Shires</th><th>Tax</th><th>Gold</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <p style="font-size:12.5px"><b>Victory Goal:</b> Conquer all 3 Norman Home Castles (Norfolk, Buckingham, Cornwall) or claim 13 of England’s 18 shires to be crowned Defender of the Crown! Castles marked <b>♥</b> hold a captive Saxon lady.</p>
    `,
    buttons: [{ label: 'Return to Map', cls: 'gold' }]
  });
}

// --- END PLAYER TURN & AI MONTH ---
function endPlayerTurn() {
  const check = checkCampaignEnd(state);
  if (check.ended) { renderEnding(check); return; }

  const { incomingAttack, tournamentInvite } = advanceMonth(state);

  if (incomingAttack) {
    const atk = state.lords[incomingAttack.attackerId];
    const terr = state.territories[incomingAttack.territoryId];
    const p = getPlayer(state);
    const defArmy = terr.homeCastleOf === state.heroId ? p.homeArmy : getGarrisonForTerritory(state, terr.id);
    showModal({
      title: `${terr.name} Under Attack!`,
      kicker: 'Norman Invasion',
      bodyHtml: `<p><b>${atk.name}</b> marches into <b>${terr.name}</b> with <b>${incomingAttack.army.soldiers} Soldiers and ${incomingAttack.army.knights} Knights</b>! Rally your defenders!</p>`,
      buttons: [{
        label: 'Defend the Shire! →',
        cls: 'crimson',
        onClick: () => {
          startBattle(terr.name, p, atk.name, atk.color, atk.leadership,
            defArmy, incomingAttack.army, terr.castle ? 50 : 0, false, res => {
              if (terr.homeCastleOf === state.heroId) p.homeArmy = { ...res.playerArmy };
              if (!res.won) {
                if (terr.homeCastleOf === state.heroId) {
                  p.alive = false;
                } else {
                  terr.owner = atk.id;
                  logEvent(`${atk.name} seized ${terr.name} from your realm!`);
                }
              } else {
                logEvent(`Repelled ${atk.name}’s assault on ${terr.name}!`);
              }
              const end2 = checkCampaignEnd(state);
              if (end2.ended) renderEnding(end2);
              else renderStrategy();
            });
        }
      }]
    });
    return;
  }

  renderStrategy();
  if (tournamentInvite !== null) {
    openTournamentSetup(tournamentInvite);
  }
}

// ==========================================
// 4. ACTION MINI-GAME LAUNCHERS
// ==========================================
function mountActionStage(controlsHtml) {
  activeView = 'action';
  mapController = null;
  updateTopBar();
  stage.innerHTML = `
    <div class="action-wrap">
      <div class="canvas-stage">
        <canvas id="actionCanvas" width="1280" height="720"></canvas>
      </div>
      ${controlsHtml ? `<div class="action-controls" id="actCtrl">${controlsHtml}</div>` : ''}
    </div>
  `;
  return stage.querySelector('#actionCanvas');
}

function startJoust(playerLord, opponent, stakesText, onComplete) {
  stopAction();
  sound.playTheme('tour');
  const cv = mountActionStage(`
    <button class="gold" id="jCharge">Lower Lance · Charge (Space)</button>
    <span class="ctrl-hint-span" style="font-family:system-ui;font-size:11px;color:#e7d5b1;align-self:center">Aim Mouse / Touch / Arrows squarely at the golden Shield Boss!</span>
  `);
  actionGame = new JoustGame(cv, { playerLord, opponent, stakesText, artMode, onComplete: res => {
    stopAction(); onComplete(res);
  }});
  const btn = stage.querySelector('#jCharge');
  btn.onclick = () => { sound.init(); actionGame?.startCharge(); };
}

function startSwordfight(playerLord, targetLord, castleName, robinHelp, hasCaptiveLady, onComplete) {
  stopAction();
  sound.playTheme('swords');
  const cv = mountActionStage(`
    <button id="swBack">← Back (A)</button>
    <button id="swFwd">Step In → (D)</button>
    <button class="gold" id="swStrike">Strike (Space)</button>
    <button id="swParry">Parry (S)</button>
    <button class="crimson" id="swFlee">Flee (Esc)</button>
  `);
  actionGame = new SwordGame(cv, { playerLord, targetLord, castleName, robinHelp, hasCaptiveLady, artMode, onComplete: res => {
    stopAction(); onComplete(res);
  }});
  const hold = (id, key) => {
    const el = stage.querySelector(id);
    el.onpointerdown = e => { e.preventDefault(); if (actionGame) actionGame.keys[key] = true; };
    el.onpointerup = el.onpointerleave = el.onpointercancel = () => { if (actionGame) actionGame.keys[key] = false; };
  };
  hold('#swBack', 'ArrowLeft');
  hold('#swFwd', 'ArrowRight');
  stage.querySelector('#swStrike').onpointerdown = e => { e.preventDefault(); sound.init(); actionGame?.doStrike(); };
  stage.querySelector('#swParry').onpointerdown = e => { e.preventDefault(); sound.init(); actionGame?.doParry(); };
  stage.querySelector('#swFlee').onclick = () => { sound.init(); actionGame?.flee(); };
}

function startSiege(castleName, defLord, playerArmy, garrison, wallIntegrity, onComplete) {
  stopAction();
  sound.playTheme('siege');
  const cv = mountActionStage(`
    <button class="gold" id="sgBoulder">1 · Boulder</button>
    <button id="sgFire">2 · Fire</button>
    <button id="sgPlague">3 · Plague</button>
    <button id="sgDown">Ang −</button>
    <button id="sgUp">Ang +</button>
    <button class="gold" id="sgLaunch">Hold to Fire</button>
    <button class="crimson" id="sgStorm">Storm!</button>
    <button id="sgRetreat">Retreat</button>
  `);
  actionGame = new SiegeGame(cv, {
    castleName, defenderName: defLord.name, defenderColor: defLord.color,
    playerArmy, garrison, wallIntegrity, artMode,
    onComplete: res => { stopAction(); onComplete(res); }
  });
  const refreshAmmoBtns = () => {
    if (!actionGame) return;
    stage.querySelector('#sgBoulder').className = actionGame.ammo === 'boulder' ? 'gold' : '';
    stage.querySelector('#sgFire').className = actionGame.ammo === 'fire' ? 'gold' : '';
    stage.querySelector('#sgPlague').className = actionGame.ammo === 'disease' ? 'gold' : '';
    stage.querySelector('#sgFire').textContent = `2 · Fire (${actionGame.ammoStock.fire})`;
    stage.querySelector('#sgPlague').textContent = `3 · Plague (${actionGame.ammoStock.disease})`;
  };
  refreshAmmoBtns();
  stage.querySelector('#sgBoulder').onclick = () => { actionGame?.setAmmo('boulder'); refreshAmmoBtns(); };
  stage.querySelector('#sgFire').onclick = () => { actionGame?.setAmmo('fire'); refreshAmmoBtns(); };
  stage.querySelector('#sgPlague').onclick = () => { actionGame?.setAmmo('disease'); refreshAmmoBtns(); };
  stage.querySelector('#sgDown').onclick = () => { if (actionGame) actionGame.angle = Math.max(22, actionGame.angle - 3); sound.playClick(); };
  stage.querySelector('#sgUp').onclick = () => { if (actionGame) actionGame.angle = Math.min(64, actionGame.angle + 3); sound.playClick(); };
  const fireBtn = stage.querySelector('#sgLaunch');
  fireBtn.onpointerdown = e => { e.preventDefault(); sound.init(); actionGame?.beginCharge(); };
  fireBtn.onpointerup = fireBtn.onpointerleave = () => { actionGame?.releaseShot(); refreshAmmoBtns(); };
  stage.querySelector('#sgStorm').onclick = () => { sound.init(); actionGame?.stormNow(); };
  stage.querySelector('#sgRetreat').onclick = () => { sound.init(); actionGame?.retreatSiege(); };
}

function startBattle(territoryName, playerLord, enemyName, enemyColor, enemyLeadership, playerArmy, enemyArmy, wallBonus, robinBoost, onComplete) {
  stopAction();
  sound.playTheme('battle');
  const cv = mountActionStage(`
    <button id="btFerocious">Ferocious Attack</button>
    <button class="gold" id="btStand">Stand &amp; Fight</button>
    <button id="btFlank">Outflank (Knights)</button>
    <button class="crimson" id="btRetreat">Wild Retreat</button>
  `);
  actionGame = new BattleGame(cv, {
    territoryName, playerLord, enemyName, enemyColor, enemyLeadership,
    playerArmy, enemyArmy, wallBonus, robinBoost, artMode,
    onComplete: res => { stopAction(); onComplete(res); }
  });
  const setT = (tac, id) => {
    actionGame?.setTactic(tac);
    ['#btFerocious', '#btStand', '#btFlank'].forEach(s => {
      const b = stage.querySelector(s); if (b) b.className = s === id ? 'gold' : '';
    });
  };
  stage.querySelector('#btFerocious').onclick = () => setT('ferocious', '#btFerocious');
  stage.querySelector('#btStand').onclick = () => setT('stand', '#btStand');
  stage.querySelector('#btFlank').onclick = () => setT('outflank', '#btFlank');
  stage.querySelector('#btRetreat').onclick = () => actionGame?.setTactic('retreat');
}

// ==========================================
// 5. VICTORY CORONATION / DEFEAT ENDING
// ==========================================
function renderEnding(res) {
  stopAction();
  sound.playTheme(res.victory ? 'victory' : 'defeat');
  clearSave();
  const s = state.stats;
  showModal({
    title: res.victory ? 'Hail, Defender of the Crown!' : 'England Falls to Darkness',
    kicker: res.victory ? `Coronation · ${MONTHS[state.month]} ${state.year}` : `Defeat · ${MONTHS[state.month]} ${state.year}`,
    sceneHd: res.victory ? 'coronation.jpg' : 'title.jpg',
    sceneAmiga: res.victory ? 'closing.png' : 'splash2.png',
    bodyHtml: `
      <p>${res.reason}</p>
      <div class="kpi-grid">
        <div class="kpi"><b>${state.turn}</b><span>Months</span></div>
        <div class="kpi"><b>${s.battlesWon}</b><span>Battles Won</span></div>
        <div class="kpi"><b>${s.siegesWon}</b><span>Sieges Won</span></div>
        <div class="kpi"><b>${s.joustsWon}</b><span>Jousts Won</span></div>
        <div class="kpi"><b>${s.raidsWon}</b><span>Raids Won</span></div>
        <div class="kpi"><b>${s.ladiesRescued}</b><span>Ladies Freed</span></div>
      </div>
    `,
    buttons: [
      { label: 'Begin New Campaign', cls: 'gold', onClick: () => renderHeroSelect() },
      { label: 'Title Screen', onClick: () => renderTitle() }
    ]
  });
}

// ==========================================
// 6. MAIN 60 FPS ANIMATION LOOP & BOOT
// ==========================================
function tick(ts) {
  rafId = requestAnimationFrame(tick);
  const dt = Math.min(0.05, (ts - lastTs) / 1000 || 0.016);
  lastTs = ts;
  if (activeView === 'strategy' && mapController && state) {
    mapController.render(state, dt);
  } else if (activeView === 'action' && actionGame) {
    const cur = actionGame;
    cur.step(dt);
    // Keep joust charge button cleanly disabled during charge
    const jBtn = document.getElementById('jCharge');
    if (jBtn && cur.phase) jBtn.disabled = cur.phase !== 'ready';
    if (actionGame === cur) cur.render();
  }
}

// Register PWA Service Worker cleanly on HTTP(S)
if (typeof location !== 'undefined' && /^https?:/.test(location.protocol) && navigator.serviceWorker) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

// Expose debug/test hook for verification scripts
window.__DOTC__ = {
  getState: () => state,
  getView: () => activeView,
  getAction: () => actionGame,
  renderTitle, renderHeroSelect, renderStrategy, launchQuickPractice
};

renderTitle();
rafId = requestAnimationFrame(tick);
