import { AMIGA } from './data/amiga.js';
import { sound } from './audio.js';
import {
  MONTHS, UNIT_COSTS, SKILL_LABEL, HERALDRY, CAPTIVE_LADIES,
  createNewGame, getPlayer, getOwnedTerritories, getMonthlyIncome,
  getTotalArmy, getGarrisonForTerritory, getValidConquestTargets,
  checkCampaignEnd, advanceMonth, saveGame, loadGame, clearSave,
  setGarrisonForTerritory, resolveInvasion, baseGarrison, addArmies, recallStrandedArmy, TOURNAMENT_PURSE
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
// The art style and sound chosen last time.
const SETTINGS_KEY = 'dotc_2026_settings';
const settings = (() => { try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; } catch { return {}; } })();
let artMode = (settings.art || state?.artMode) === 'amiga' ? 'amiga' : 'hd';
sound.amigaMix = !!settings.amigaMix;
sound.muted = !!settings.muted;
const keepSettings = () => {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify({ art: artMode, amigaMix: sound.amigaMix, muted: sound.muted })); } catch {}
};
let activeView = 'title'; // title | select | strategy | action
let mapController = null;
let mapView = null; // kept between visits so the map is only prepared once
let paused = false;
let inCampaign = false;
let actionGame = null;
let mapSelectionMode = null; // null | 'conquest' | 'raid' | 'castle' | 'joustLand'
let rafId = 0;
let lastTs = 0;

const fmtUnit = (n, s, p) => `${n} ${n === 1 ? s : p}`;
const fmtArmy = a => `${fmtUnit(a.soldiers, 'Soldier', 'Soldiers')} · ${fmtUnit(a.knights, 'Knight', 'Knights')} · ${fmtUnit(a.catapults, 'Catapult', 'Catapults')}`;

// Fetch the pictures ahead of time, so no scene opens blank or half drawn on a slow line: those of the
// art style in use first, then the small 1986 set, then the figures. Holding on to them keeps them in memory.
const PLATES = {
  hd: ['title.jpg', 'joust.jpg', 'siege.jpg', 'courtyard.jpg', 'sherwood.jpg', 'hearth.jpg', 'battle.jpg', 'battle_charge.jpg', 'coronation.jpg', 'hero_wilfred.jpg', 'hero_cedric.jpg', 'hero_geoffrey.jpg', 'hero_wolfric.jpg'],
  amiga: ['splash2.png', 'char.png', 'sherwood.png', 'joust.png', 'charge.png', 'siege.png', 'sword2.png', 'love.png', 'battle.png', 'closing.png', 'sprites/joust_knight_amiga.png', 'sprites/sword_hero_amiga.png', 'sprites/sword_guard_amiga.png']
};
const FIGURES = ['joust_rider.png', 'joust_horse.png', 'joust_horse_bare.png', 'joust_lance_hd.png', 'siege_engine.png', 'siege_arm.png', 'siege_boulder.png', 'duel_guard.png', 'duel_captain.png', 'duel_leg_back.png', 'duel_leg_front.png', 'duel_forearm.png', 'duel_sword.png', 'foot_a.webp', 'foot_b.webp', 'cav_lance.webp', 'cav_pair.webp', 'cav_front.webp'];
const held = new Map();
function fetchAhead(folder, names) {
  return Promise.all(names.map(n => {
    const src = `/art/${folder}/${n}`;
    if (!held.has(src)) {
      const img = new Image();
      held.set(src, new Promise(done => { img.onload = () => done(img); img.onerror = () => { held.delete(src); done(null); }; }));
      img.src = src;
    }
    return held.get(src);
  }));
}
const fetchPictures = () => fetchAhead(artMode, PLATES[artMode]).then(() => fetchAhead('amiga', PLATES.amiga)).then(() => fetchAhead('hd/sprites', FIGURES));
fetchPictures();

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
  if (state && inCampaign && activeView !== 'title' && activeView !== 'select') {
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
  keepSettings();
  // Not in the middle of a fight: it would save the price paid without the result.
  if (state) { state.artMode = artMode; if (activeView !== 'action') saveGame(state); }
  fetchPictures();
  if (actionGame) actionGame.artMode = artMode;
  updateTopBar();
  refreshArt();
};

btnMix.onclick = () => {
  sound.init(); sound.toggleMix(); sound.playClick();
  keepSettings();
  updateTopBar();
};

btnMute.onclick = () => {
  sound.init(); sound.setMuted(!sound.muted);
  keepSettings();
  updateTopBar();
};

btnMenu.onclick = () => {
  sound.init(); sound.playClick();
  // Walking out of a campaign fight counts as leaving the field, not as if it never happened.
  if (activeView === 'action' && actionGame && inCampaign) { confirmForfeit(); return; }
  renderTitle();
};

// The second half of a double click must not press whatever has just appeared under the pointer.
let quietUntil = 0;
const settle = () => { quietUntil = performance.now() + 320; };
for (const type of ['click', 'pointerdown']) {
  window.addEventListener(type, e => {
    if (e.isTrusted && performance.now() < quietUntil && stage.contains(e.target)) { e.stopImmediatePropagation(); e.preventDefault(); }
  }, true);
}
window.addEventListener('keydown', e => {
  if (e.code !== 'Escape' || !stage.querySelector('.modal-backdrop')) return;
  e.stopImmediatePropagation();
  if (paused || stage.querySelector('.modal-close')) closeModal();
}, true);

// A dialog over a fight stops the fight, so its keys must not reach it.
window.addEventListener('keydown', e => { if (paused) e.stopImmediatePropagation(); }, true);
// A key let go in another window is never reported here: without this the swordsman walks on by himself.
window.addEventListener('blur', () => { if (actionGame?.keys) actionGame.keys = {}; });
document.addEventListener('visibilitychange', () => sound.setHidden(document.hidden));

function confirmForfeit() {
  if (paused) return;
  paused = true;
  const last = actionGame.lastStand;
  showModal({
    title: last ? 'Give up your stronghold?' : 'Leave the fight?',
    kicker: 'Campaign',
    bodyHtml: last ? '<p>This is your home castle. If you leave it to the enemy, <b>your campaign is over</b>.</p>'
      : '<p>Leaving now counts as giving up this fight. Your campaign carries on from there.</p>',
    onClose: () => { paused = false; },
    buttons: [
      { label: 'Keep fighting', cls: 'gold' },
      { label: 'Give up the fight', cls: 'crimson', onClick: () => actionGame?.forfeit() }
    ]
  });
}

// A campaign fight is saved as it goes, with the result it has if you leave now. Reloading the page
// is then the same as walking out: it cannot undo a fight that is going badly.
let fightSavedAt = 0;
function recordFight() {
  const fight = state?.pendingAction;
  if (!inCampaign || !actionGame || !fight) return;
  if (fight.type === 'fight') fight.res = actionGame.ifLeft();
  else if (fight.type === 'invasion') {
    // An attack on you is not given up: the men still standing fight on.
    fight.stand = { defenders: { ...actionGame.pArmy }, robinBoost: actionGame.robinBoost, res: actionGame.outcome };
    fight.army = { ...actionGame.eArmy };
  } else return;
  fight.over = !!actionGame.outcome;
  fightSavedAt = performance.now();
  saveGame(state);
}
window.addEventListener('pagehide', recordFight);
document.addEventListener('visibilitychange', () => { if (document.hidden) recordFight(); }); // phones close hidden pages without a word

function beginFight(fight, start) {
  state.pendingAction = { type: 'fight', ...fight };
  start(res => endFight(fight, res));
  recordFight();
}

function endFight(fight, res) {
  state.pendingAction = null;
  if (fight.kind === 'joust') { handleJoustOutcome(state.lords[fight.oppId], fight.stakes, fight.oppShireId, fight.myShireId, res); return; }
  const t = state.territories[fight.territoryId], lord = t.owner === null ? null : state.lords[t.owner];
  if (fight.kind === 'raid') handleRaidOutcome(lord, t, fight.hasLady, res);
  else if (fight.kind === 'siege') handleSiegeOutcome(t, lord, res);
  else handleConquestOutcome(t, lord, fight.wasSiege, res);
}

// Back from a reload in the middle of a fight.
function resumeFight({ res, over, ...fight }) {
  if (over) { endFight(fight, res); return; }
  const place = fight.kind === 'joust' ? 'the lists at Ashby' : fight.kind === 'raid' ? `the raid on ${state.territories[fight.territoryId].name} Castle`
    : fight.kind === 'siege' ? `the siege of ${state.territories[fight.territoryId].name} Castle` : `the battle for ${state.territories[fight.territoryId].name}`;
  showModal({
    title: 'You Left the Fight',
    kicker: 'Campaign',
    bodyHtml: `<p>You left ${place} before it was over, so it counts as giving up.</p>`,
    buttons: [{ label: 'Continue', cls: 'gold', onClick: () => endFight(fight, res) }]
  });
}

function stopAction() {
  if (actionGame) {
    actionGame.destroy();
    actionGame = null;
  }
  paused = false;
  cancelSelection();
}

let modalOnClose = null;

function showModal({ title, kicker = 'Chronicle of England', bodyHtml, buttons = [], sceneHd = '', sceneAmiga = '', dismissible = false, onClose = null }) {
  const old = stage.querySelector('.modal-backdrop'), swapping = !!old;
  if (old?.querySelector('h2').textContent !== title) settle();
  closeModal();
  modalOnClose = onClose;
  const ctrl = document.getElementById('actCtrl');
  if (ctrl) ctrl.classList.add('covered');
  const bd = document.createElement('div');
  bd.className = 'modal-backdrop' + (sceneHd ? ' has-scene' : '') + (sceneHd === 'sherwood.jpg' ? ' panel-left' : '') + (swapping ? ' swapped' : '');
  if (sceneHd) setArt(bd, sceneHd, sceneAmiga || sceneHd);
  const card = document.createElement('div');
  card.className = 'modal-card';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-label', title);
  card.innerHTML = `
    ${dismissible ? '<button class="modal-close" aria-label="Close">×</button>' : ''}
    <small>${kicker}</small>
    <h2>${title}</h2>
    <div class="modal-body">${bodyHtml}</div>
    <div class="btn-row" id="modalBtns"></div>
  `;
  card.tabIndex = -1;
  bd.appendChild(card);
  for (const el of stage.children) el.inert = true; // the keyboard cannot reach the buttons underneath
  stage.appendChild(bd);
  card.focus({ preventScroll: true });

  const xBtn = card.querySelector('.modal-close');
  if (xBtn) xBtn.onclick = () => { sound.playClick(); closeModal(); };

  const row = card.querySelector('#modalBtns');
  buttons.forEach(b => {
    const el = document.createElement('button');
    el.textContent = b.label;
    if (b.cls) el.className = b.cls;
    el.onclick = () => {
      sound.init(); sound.playClick();
      closeModal();
      if (b.onClick) b.onClick();
    };
    row.appendChild(el);
  });
}

function closeModal() {
  stage.querySelectorAll('.modal-backdrop').forEach(el => el.remove());
  for (const el of stage.children) el.inert = false;
  document.getElementById('actCtrl')?.classList.remove('covered');
  const cb = modalOnClose;
  modalOnClose = null;
  cb?.();
}

// Pictures that follow the Art switch carry both file names, so they can change in place.
function setArt(el, hd, amiga) {
  el.dataset.hd = hd; el.dataset.amiga = amiga;
  el.style.backgroundImage = `url('${artUrl(hd, amiga)}')`;
  el.classList.toggle('pixel', artMode === 'amiga');
}

function refreshArt() {
  document.body.classList.toggle('amiga', artMode === 'amiga');
  document.querySelectorAll('[data-hd]').forEach(el => setArt(el, el.dataset.hd, el.dataset.amiga));
  document.querySelectorAll('[data-portrait]').forEach(el => { el.outerHTML = portrait(Number(el.dataset.portrait), el.dataset.cls); });
}

// 1986 faces are cropped from the original character screen (320×200).
const AMIGA_FACES = { 0: [53, 6], 2: [223, 8], 1: [53, 100], 3: [223, 101] };
function portrait(id, cls) {
  const name = AMIGA.lords[id].name, data = `data-portrait="${id}" data-cls="${cls}"`;
  if (artMode === 'amiga') {
    const [x, y] = AMIGA_FACES[id], size = 52;
    return `<div class="${cls} face" ${data} role="img" aria-label="${name}" style="background-size:${32000 / size}% ${20000 / size}%;background-position:${x / (320 - size) * 100}% ${y / (200 - size) * 100}%"></div>`;
  }
  return `<img class="${cls}" ${data} src="/art/hd/${HERALDRY[id].portrait}" alt="${name}" />`;
}

// ==========================================
// 1. TITLE SCREEN & QUICK-PLAY PRACTICE
// ==========================================
function renderTitle() {
  activeView = 'title';
  mapController = null;
  closeModal();
  stopAction();
  inCampaign = false;
  updateTopBar();
  sound.preload('intro');
  sound.playTheme('intro');

  const saved = loadGame();
  stage.innerHTML = `
    <section class="hero-screen title-screen" id="heroBg">
      <div class="hero-inner">
        <div class="title-box">
          <small class="title-kicker">Cinemaware 1986 · 2026 High-Resolution Rebuild</small>
          <h1 class="title-emblem">Defender of<br/>the Crown</h1>
          <div class="title-sub">“King Richard is slain. Unite Saxon England and reclaim the throne.”</div>
          <div class="btn-row">
            ${saved ? `<button class="gold" id="btnCont">Continue (${MONTHS[saved.month]} ${saved.year})</button>` : ''}
            <button class="${saved ? '' : 'gold'}" id="btnNew">Begin New Campaign</button>
            <button id="btnGallery">1986 vs 2026 Art</button>
          </div>
          <div class="practice">
            <small>Practise a single event</small>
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
  setArt(stage.querySelector('#heroBg'), 'title.jpg', 'splash2.png');

  stage.querySelector('#btnNew').onclick = () => { sound.init(); sound.playClick(); renderHeroSelect(); };
  if (saved) {
    stage.querySelector('#btnCont').onclick = () => {
      sound.init(); sound.playClick();
      state = saved; state.artMode = artMode;
      renderStrategy();
      if (state.pendingAction?.type === 'invasion') openInvasion(state.pendingAction);
      else if (state.pendingAction?.type === 'fight') resumeFight(state.pendingAction);
      else if (state.pendingAction?.type === 'tournament') openTournamentSetup(state.pendingAction.hostId);
      else if (state.pendingAction?.type === 'monthEnd') endPlayerTurn();
    };
  }
  stage.querySelector('#btnGallery').onclick = () => { sound.init(); sound.playClick(); openGallery(); };
  stage.querySelector('#qJoust').onclick = () => { sound.init(); launchQuickPractice('joust'); };
  stage.querySelector('#qSword').onclick = () => { sound.init(); launchQuickPractice('sword'); };
  stage.querySelector('#qSiege').onclick = () => { sound.init(); launchQuickPractice('siege'); };
  stage.querySelector('#qBattle').onclick = () => { sound.init(); launchQuickPractice('battle'); };
}

function launchQuickPractice(kind) {
  inCampaign = false;
  const demo = createNewGame(0, 1);
  demo.artMode = artMode;
  const p = getPlayer(demo);
  const brian = demo.lords[5];
  if (kind === 'joust') {
    startJoust(p, brian, 'Practice Exhibition · Fame & Glory', res => {
      showModal({
        title: res.won ? 'Victory in the Lists!' : res.result === 'draw' ? 'Honours Even' : 'Defeat at Ashby',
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
    startSiege(p, 'Norfolk', brian, { soldiers: 35, knights: 5, catapults: 2 }, { soldiers: 26, knights: 4, catapults: 0 }, 100, res => {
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
      { soldiers: 36, knights: 5, catapults: 1 }, { soldiers: 34, knights: 4, catapults: 1 }, { mode: 'field' }, res => {
        showModal({
          title: res.won ? 'Field Victory!' : res.retreated ? 'Orderly Withdrawal' : 'Defeat on the Field',
          kicker: 'Practice Field Battle',
          bodyHtml: `<p>Your surviving host: <b>${fmtArmy(res.playerArmy)}</b>.</p>`,
          sceneHd: 'battle.jpg', sceneAmiga: 'battle.png',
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
    ['Ashby Jousting Lists', 'joust.jpg', 'joust.png'],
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
  sound.playTheme('intro', true); // the original 1986 score, from its first bar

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
        ${portrait(id, 'lord-portrait')}
        <h3>${l.name}</h3>
        <div class="lord-motto">“${h.motto}”</div>
        <div class="stat-line"><span>Leadership</span>${fmt(l.leadership)}</div>
        <div class="stat-line"><span>Jousting</span>${fmt(l.jousting)}</div>
        <div class="stat-line"><span>Swordplay</span>${fmt(sw)}</div>
      </div>
    `;
  }).join('');

  stage.innerHTML = `
    <section class="hero-screen select-screen" id="heroBg">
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

  setArt(stage.querySelector('#heroBg'), 'title.jpg', 'closing.png');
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
  const begin = () => {
    sound.playHorn([62, 69, 74]);
    state = createNewGame(selectedHero, selectedDiff);
    state.artMode = artMode;
    saveGame(state);
    renderStrategy();
  };
  stage.querySelector('#btnStartCamp').onclick = () => {
    sound.init();
    const saved = loadGame();
    if (!saved) { begin(); return; }
    showModal({
      title: 'Give up your saved campaign?',
      kicker: `${getPlayer(saved).name} · ${MONTHS[saved.month]} ${saved.year}`,
      bodyHtml: '<p>There is room for one campaign. Starting a new one <b>replaces the one you have saved</b>.</p>',
      buttons: [{ label: 'Keep my campaign', cls: 'gold' }, { label: 'Start afresh', cls: 'crimson', onClick: begin }]
    });
  };
  stage.querySelector('#btnBackTitle').onclick = () => { sound.playClick(); renderTitle(); };
}

// ==========================================
// 3. GRAND STRATEGY MAP VIEW
// ==========================================
function renderStrategy() {
  activeView = 'strategy';
  stopAction();
  inCampaign = true;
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
        <div class="map-frame"></div>
        <div class="map-prompt" id="mapPrompt" hidden><span></span><button class="small" id="mapCancel">Cancel</button></div>
        <div class="shire-card" id="shireCard" hidden></div>
      </div>
      <aside class="sidebar">
        <div class="lord-header">
          ${portrait(p.id, 'lord-face')}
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

  if (!mapView) {
    const cv = document.createElement('canvas');
    cv.id = 'mapCanvas';
    stage.querySelector('.map-frame').appendChild(cv);
    mapView = new EnglandMap(cv, onTerritoryClicked, updateShireCard);
  } else stage.querySelector('.map-frame').appendChild(mapView.canvas);
  mapController = mapView;
  mapController.hovered = -1;
  stage.querySelector('#mapCancel').onclick = () => { sound.playClick(); cancelSelection(); };
  updateShireCard(-1);

  stage.querySelector('#ordConquest').onclick = () => { sound.init(); sound.playClick(); cancelSelection(); openCampaignOrders(); };
  stage.querySelector('#ordBuild').onclick = () => { sound.init(); sound.playClick(); cancelSelection(); openBuildArmy(); };
  stage.querySelector('#ordRaid').onclick = () => { sound.init(); sound.playClick(); cancelSelection(); beginRaidSelection(); };
  stage.querySelector('#ordTour').onclick = () => { sound.init(); sound.playClick(); cancelSelection(); openTournamentSetup(null); };
  stage.querySelector('#ordRobin').onclick = () => { sound.init(); sound.playClick(); cancelSelection(); openSherwood(); };
  stage.querySelector('#ordRealm').onclick = () => { sound.init(); sound.playClick(); cancelSelection(); openRealmLedger(); };
  stage.querySelector('#ordEndMonth').onclick = () => { sound.init(); sound.playClick(); cancelSelection(); endPlayerTurn(); };
}

// Ask the player to pick a shire on the map.
function selectOnMap(mode, ids, prompt) {
  mapSelectionMode = mode;
  mapController?.setHighlights(ids);
  const el = document.getElementById('mapPrompt');
  if (el) { el.hidden = false; el.firstElementChild.textContent = prompt; }
}

function cancelSelection() {
  mapSelectionMode = null;
  mapView?.setHighlights([]);
  const el = document.getElementById('mapPrompt');
  if (el) el.hidden = true;
}

function updateShireCard(hovered) {
  const el = document.getElementById('shireCard');
  if (!el || !state) return;
  const id = hovered >= 0 ? hovered : state.selectedTerritory;
  const t = state.territories[id];
  el.hidden = !t;
  if (!t) return;
  const owner = t.owner === null ? null : state.lords[t.owner], g = getGarrisonForTerritory(state, id);
  const lady = owner?.captiveLady && owner.homeTerritory === id ? CAPTIVE_LADIES.find(l => l.id === owner.captiveLady) : null;
  el.style.borderTopColor = owner ? owner.color : '#8a6a3c';
  el.innerHTML = `
    <b>${t.name}${t.castle ? ' Castle' : ''}</b>
    <span>${owner ? (owner.id === state.heroId ? 'Yours' : `Held by ${owner.name}`) : 'Unclaimed'}</span>
    <span>Tax ${t.income}g a month · ${fmtUnit(g.soldiers, 'soldier', 'soldiers')}, ${fmtUnit(g.knights, 'knight', 'knights')}${g.catapults ? `, ${fmtUnit(g.catapults, 'catapult', 'catapults')}` : ''}</span>
    ${lady ? `<span class="lady">♥ ${lady.name} is held here</span>` : ''}`;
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
  updateShireCard(terrId);
  const t = state.territories[terrId];
  const p = getPlayer(state);

  if (mapSelectionMode === 'castle') {
    if (t.owner !== state.heroId) {
      showToast('You must select a territory of your own!'); return;
    }
    if (t.castle) {
      showToast('That shire already has a fortress!'); return;
    }
    if (p.gold < UNIT_COSTS.castle) {
      cancelSelection();
      showToast(`A castle costs ${UNIT_COSTS.castle} gold and you have ${p.gold}.`); return;
    }
    p.gold -= UNIT_COSTS.castle;
    t.castle = true;
    t.wallIntegrity = 100;
    t.garrison.knights = Math.max(t.garrison.knights, 2);
    sound.playGold();
    logEvent(`Erected a mighty stone fortress in ${t.name} for ${UNIT_COSTS.castle} gold.`);
    cancelSelection();
    refreshSidebar();
    return;
  }

  if (mapSelectionMode === 'raid') {
    if (!t.castle || t.owner === null || t.owner === state.heroId) {
      showToast('Select an enemy lord’s castle to raid!'); return;
    }
    cancelSelection();
    const targetLord = state.lords[t.owner];
    const hasLady = targetLord.captiveLady && targetLord.homeTerritory === t.id;
    const robinHelp = state.robinRaidBoost;
    state.robinRaidBoost = false;
    beginFight({ kind: 'raid', territoryId: t.id, hasLady }, done => startSwordfight(p, targetLord, t.name, robinHelp, hasLady, done));
    return;
  }

  if (mapSelectionMode === 'conquest') {
    const valid = getValidConquestTargets(state);
    if (!valid.includes(terrId)) {
      showToast('You can move your campaign army into neighbouring territories only!'); return;
    }
    cancelSelection();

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
      const enemyLord = t.owner === null ? null : state.lords[t.owner];
      const defLord = enemyLord || levyOf(t); // a castle can stand unclaimed after its lord is stripped of it
      const gar = getGarrisonForTerritory(state, terrId);
      beginFight({ kind: 'siege', territoryId: t.id }, done => startSiege(p, t.name, defLord, p.campaignArmy, gar, t.wallIntegrity, done));
      return;
    }

    // Unclaimed territory with light militia OR Rival field territory
    const gar = getGarrisonForTerritory(state, terrId);
    const enemyLord = t.owner !== null ? state.lords[t.owner] : null;
    if (t.owner === null && getTotalArmy(p.campaignArmy) >= gar.soldiers * 1.5) {
      // Swift bloodless conquest of unclaimed shire!
      t.owner = state.heroId;
      p.campaignArmy.location = terrId;
      p.campaignArmy.soldiers = Math.max(Math.min(1, p.campaignArmy.soldiers), p.campaignArmy.soldiers - Math.max(1, Math.floor(t.vassals * 0.4)));
      sound.playHorn([62, 69, 74]);
      logEvent(`Claimed ${t.name} for the Saxon banner! (+${t.income} gold/month)`);
      endPlayerTurn();
      return;
    }

    const boost = state.robinBattleBoost;
    state.robinBattleBoost = false;
    const foe = enemyLord || levyOf(t);
    beginFight({ kind: 'battle', territoryId: t.id, wasSiege: false }, done => startBattle(
      t.name, p, foe.name, foe.color, foe.leadership,
      p.campaignArmy, gar, { mode: 'field', robinBoost: boost }, done
    ));
  }
}

// The men who hold a shire no lord has claimed.
const levyOf = t => ({ name: `${t.name} Levy`, color: '#6e5638', leadership: 4 });

// The month's deed is done. Saved with the game, so going to the title and back does not hand out a second one.
const spendMonth = () => { state.pendingAction = { type: 'monthEnd' }; };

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
            <button class="small gold" id="buyS1" ${p.gold < 1 ? 'disabled' : ''}>+1 (1g)</button>
            <button class="small gold" id="buyS5" ${p.gold < 5 ? 'disabled' : ''}>+5 (5g)</button>
            <button class="small gold" id="buyS10" ${p.gold < 10 ? 'disabled' : ''}>+10 (10g)</button>
          </div>
        </div>
        <div class="shop-row">
          <div><b>Knights</b> (${UNIT_COSTS.knights}g) · Home: <b>${p.homeArmy.knights}</b></div>
          <div class="qty">
            <button class="small gold" id="buyK1" ${p.gold < 8 ? 'disabled' : ''}>+1 (8g)</button>
          </div>
        </div>
        <div class="shop-row">
          <div><b>Catapults</b> (${UNIT_COSTS.catapults}g) · Home: <b>${p.homeArmy.catapults}</b></div>
          <div class="qty">
            <button class="small gold" id="buyC1" ${p.gold < 15 ? 'disabled' : ''}>+1 (15g)</button>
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
        { label: 'Done' }
      ],
      onClose: () => { saveGame(state); refreshSidebar(); }
    });

    const buy = (unit, qty, cost) => {
      if (p.gold < cost) return;
      p.gold -= cost; p.homeArmy[unit] += qty;
      sound.playGold(); saveGame(state); modalOnClose = null; renderShop();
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
        selectOnMap('castle', eligible, `Choose one of your shires for the new castle (${UNIT_COSTS.castle}g)`);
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
        <p style="font-size:13.5px">Transfer men between your Home Castle garrison and your Campaign Army, then send them forth to conquer neighbouring shires!</p>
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
            sound.preload('siege');
            sound.preload('battle');
            selectOnMap('conquest', targets, 'Choose a highlighted shire to march to or attack');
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

function handleSiegeOutcome(t, enemyLord, siegeRes) {
  const p = getPlayer(state), defLord = enemyLord || levyOf(t);
  t.wallIntegrity = siegeRes.wallIntegrity;
  setGarrisonForTerritory(state, t.id, siegeRes.garrison);
  if (siegeRes.action === 'retreat') {
    logEvent(`Lifted the siege of ${t.name} Castle (walls at ${t.wallIntegrity}%).`);
    endPlayerTurn();
    return;
  }
  // Storm the castle walls in a Field Battle!
  const boost = state.robinBattleBoost;
  state.robinBattleBoost = false;
  beginFight({ kind: 'battle', territoryId: t.id, wasSiege: true }, done => startBattle(t.name, p, defLord.name, defLord.color, defLord.leadership,
    p.campaignArmy, siegeRes.garrison, { mode: 'storm', wall: t.wallIntegrity, robinBoost: boost }, done));
}

function handleConquestOutcome(terr, enemyLord, wasSiege, res) {
  spendMonth();
  const p = getPlayer(state);
  p.campaignArmy = { ...res.playerArmy, location: p.campaignArmy.location };

  if (res.won) {
    state.stats.battlesWon++;
    if (wasSiege) state.stats.siegesWon++;
    const wasHomeOf = terr.homeCastleOf;
    terr.owner = state.heroId;
    terr.wallIntegrity = 100;
    p.campaignArmy.location = terr.id;
    let extra = '';

    // Did we capture a rival lord's Home Castle? Eliminate them & seize their entire realm + treasury!
    if (enemyLord && wasHomeOf === enemyLord.id) {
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
      extra = ` <b>${enemyLord.name} has fallen!</b> You claim the treasury (+${loot}g) and every remaining shire!`;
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

    terr.garrison = baseGarrison(terr);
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
      sceneHd: wasSiege ? 'siege.jpg' : 'battle.jpg', sceneAmiga: wasSiege ? 'siege.png' : 'battle.png',
      buttons: [{ label: 'Continue Campaign', cls: 'gold', onClick: () => endPlayerTurn() }]
    });
  } else {
    // Lost or retreated -> survivors fall back home
    p.homeArmy = addArmies(p.homeArmy, p.campaignArmy);
    p.campaignArmy = { soldiers: 0, knights: 0, catapults: 0, location: p.homeTerritory };
    setGarrisonForTerritory(state, terr.id, res.enemyArmy);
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
  sound.preload('swords');
  selectOnMap('raid', targets, 'Choose an enemy castle to raid by night');
}

function handleRaidOutcome(targetLord, terr, hasLady, res) {
  if (!res.fled) spendMonth();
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
      bodyHtml: `<p>You fought valiantly, but the castle watch overwhelmed you. You must pay <b>${ransom} gold</b> to ${targetLord.name} to secure your release.</p>`,
      buttons: [{ label: 'Pay Ransom', cls: 'gold', onClick: () => endPlayerTurn() }]
    });
  } else {
    logEvent(`Retreated from the night raid on ${terr.name} Castle.`);
    renderStrategy();
  }
}

// --- TOURNAMENT AT ASHBY-DE-LA-ZOUCHE ---
function openTournamentSetup(hostId) {
  sound.preload('tour');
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
  let chosenId = hostId !== null && state.lords[hostId]?.alive ? hostId : rivals[0].id;
  let stakes = 'fame'; // fame | land
  let targetShireId = null;

  const renderSetup = () => {
    const opp = state.lords[chosenId];
    const oppSpares = getOwnedTerritories(state, opp.id).filter(t => t.homeCastleOf !== opp.id);
    const mySpares = getOwnedTerritories(state, state.heroId).filter(t => t.homeCastleOf !== state.heroId);
    const canLand = oppSpares.length > 0 && mySpares.length > 0;
    const myStake = mySpares[0];
    if (!canLand) stakes = 'fame';
    if (canLand && (targetShireId === null || !oppSpares.some(t => t.id === targetShireId))) {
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
          <button class="small ${stakes === 'fame' ? 'gold' : ''}" id="stFame">Joust for Fame (+${TOURNAMENT_PURSE}g &amp; Leadership)</button>
          <button class="small ${stakes === 'land' ? 'gold' : ''}" id="stLand" ${canLand ? '' : 'disabled'}>Joust for Land ${canLand ? `(${state.territories[targetShireId].name})` : '(Need spare shires)'}</button>
        </div>
        ${stakes === 'land' ? `<p style="font-size:13.5px">Win and you take <b>${state.territories[targetShireId].name}</b> (${state.territories[targetShireId].income}g a month). Lose and ${opp.short} takes your <b>${myStake.name}</b> (${myStake.income}g a month).</p>` : ''}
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
            beginFight({ kind: 'joust', oppId: opp.id, stakes, oppShireId: targetShireId, myShireId: myStake?.id }, done => startJoust(p, opp, stakeLabel, done));
          }
        },
        hostId !== null ? { label: 'Decline', onClick: () => { state.pendingAction = null; saveGame(state); } } : { label: 'Cancel' }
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
  spendMonth();
  const p = getPlayer(state);
  if (res.result === 'disgraced') {
    // Authentic 1986 horse-kill banishment penalty: lose spare non-home lands!
    let lost = 0;
    for (const t of getOwnedTerritories(state, state.heroId)) {
      if (t.homeCastleOf !== state.heroId) { t.owner = null; lost++; }
    }
    const recalled = recallStrandedArmy(state);
    logEvent(`DISGRACED AT ASHBY! Struck ${opp.name}'s charger and lost ${lost} spare ${lost === 1 ? 'shire' : 'shires'}!`);
    showModal({
      title: 'Banished in Disgrace!',
      kicker: 'Chivalry Broken',
      bodyHtml: `<p>It is a black day for those who bear your name. Having killed a knight’s horse in the lists, you are banished from Ashby and stripped of ${lost} outer ${lost === 1 ? 'shire' : 'shires'}.${recalled ? ' Your campaign army has marched home.' : ''}</p>`,
      buttons: [{ label: 'Return in Shame', cls: 'crimson', onClick: () => endPlayerTurn() }]
    });
    return;
  }

  if (res.result === 'draw') {
    logEvent(`Honours even at Ashby against ${opp.name}.`);
    showModal({
      title: 'Honours Even',
      kicker: 'Ashby-de-la-Zouche',
      sceneHd: 'joust.jpg', sceneAmiga: 'joust.png',
      bodyHtml: `<p>${res.message}</p><p>No prize is given and no land changes hands.</p>`,
      buttons: [{ label: 'Return to Map', cls: 'gold', onClick: () => endPlayerTurn() }]
    });
    return;
  }

  if (res.won) {
    state.stats.joustsWon++;
    if (stakes === 'land' && oppShireId != null) {
      const t = state.territories[oppShireId];
      t.owner = state.heroId;
      logEvent(`Champion of Ashby! Bested ${opp.name} and won ${t.name}!`);
    } else {
      p.gold += TOURNAMENT_PURSE;
      p.fame += 6;
      if (p.leadership < 10) p.leadership++;
      sound.playGold();
      logEvent(`Champion of Ashby! Bested ${opp.name} for +${TOURNAMENT_PURSE} gold and heightened renown!`);
    }
    const endCheck = checkCampaignEnd(state);
    if (endCheck.ended) { renderEnding(endCheck); return; }
    showModal({
      title: 'Champion of Ashby-de-la-Zouche!',
      kicker: 'Passage of Arms',
      sceneHd: 'joust.jpg', sceneAmiga: 'joust.png',
      bodyHtml: `<p>${res.message}</p><p>${stakes === 'land' ? `<b>${state.territories[oppShireId].name}</b> now pledges allegiance to your banner!` : `You claim the Champion’s purse (+${TOURNAMENT_PURSE}g) and your renown grows across England!`}</p>`,
      buttons: [{ label: 'Return to Map', cls: 'gold', onClick: () => endPlayerTurn() }]
    });
  } else {
    let recalled = false;
    if (stakes === 'land' && myShireId != null) {
      state.territories[myShireId].owner = opp.id;
      recalled = recallStrandedArmy(state);
      logEvent(`Defeated at Ashby by ${opp.name}; forfeited ${state.territories[myShireId].name}.`);
    } else {
      logEvent(`Beaten at Ashby by ${opp.name}.`);
    }
    showModal({
      title: 'Defeat in the Lists',
      kicker: 'Ashby-de-la-Zouche',
      bodyHtml: `<p>${res.message}</p>${stakes === 'land' && myShireId != null ? `<p><b>${state.territories[myShireId].name}</b> passes to ${opp.name}.${recalled ? ' Your campaign army has marched home.' : ''}</p>` : ''}`,
      buttons: [{ label: 'Return to Map', cls: 'gold', onClick: () => endPlayerTurn() }]
    });
  }
}

// --- SHERWOOD FOREST (ROBIN OF LOCKSLEY) ---
function openSherwood() {
  sound.playTheme('robin');
  const rem = state.robinFavors;
  // A pledge already waiting would be spent twice over.
  const canRaid = rem > 0 && !state.robinRaidBoost, canBattle = rem > 0 && !state.robinBattleBoost;
  showModal({
    title: 'Robin of Locksley · Sherwood Forest',
    kicker: `Outlaw Ally · ${rem} ${rem === 1 ? 'Favour' : 'Favours'} Remaining`,
    sceneHd: 'sherwood.jpg', sceneAmiga: 'sherwood.png',
    bodyHtml: canRaid || canBattle ? `
      <p>“Welcome to the greenwood, old friend. My Merry Men watch every Norman road from York to London. How may Sherwood serve the true Saxon cause?”</p>
      <p style="font-size:13.5px">Choose one favour (you have <b>${rem}</b> left this campaign):</p>
    ` : rem > 0 ? `<p>“My men are already pledged to your next raid and your next battle. Use them, my lord, and then come back to me.”</p>
    ` : `<p>“My archers are stretched thin across the shires, my lord—I have already given all the aid Sherwood can spare. May your blade stay true!”</p>`,
    buttons: canRaid || canBattle ? [
      ...(canRaid ? [{
        label: 'Aid My Next Night Raid',
        cls: 'gold',
        onClick: () => {
          state.robinFavors--; state.robinRaidBoost = true;
          logEvent('Robin of Locksley pledged Merry Men to distract the watch on your next night raid!');
          sound.playTheme('map'); refreshSidebar();
        }
      }] : []),
      ...(canBattle ? [{
        label: 'Send Archers to Next Battle',
        cls: 'gold',
        onClick: () => {
          state.robinFavors--; state.robinBattleBoost = true;
          logEvent('Robin of Locksley’s bowmen will flank the enemy in your next battle!');
          sound.playTheme('map'); refreshSidebar();
        }
      }] : []),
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

  settle();
  const { incomingAttack, tournamentInvite } = advanceMonth(state);

  renderStrategy();
  if (incomingAttack) { openInvasion(state.pendingAction); return; }
  if (tournamentInvite !== null) {
    openTournamentSetup(tournamentInvite);
  }
}

function openInvasion(attack) {
  const atk = state.lords[attack.attackerId];
  const terr = state.territories[attack.territoryId];
  const p = getPlayer(state);
  const defenders = attack.stand?.defenders || getGarrisonForTerritory(state, terr.id);
  const settled = res => {
    const { lost } = resolveInvasion(state, attack, res);
    logEvent(lost ? `${atk.name} seized ${terr.name} from your realm!` : `Drove ${atk.name} back from ${terr.name}!`);
    const end = checkCampaignEnd(state);
    if (end.ended) { renderEnding(end); return; }
    renderStrategy();
    showModal({
      title: lost ? `${terr.name} Is Lost` : `${terr.name} Holds!`,
      kicker: 'Norman Invasion',
      bodyHtml: `<p>${lost ? `${atk.name} now holds ${terr.name}. Your survivors have fallen back to ${state.territories[p.homeTerritory].name}.` : `${atk.name} is beaten back. Your survivors: <b>${fmtArmy(res.playerArmy)}</b>.`}</p>`,
      buttons: [{ label: 'Return to Map', cls: 'gold' }]
    });
  };
  if (attack.stand?.res) { settled(attack.stand.res); return; } // the page was closed as the last man fell
  showModal({
    title: `${terr.name} Under Attack!`,
    kicker: 'Norman Invasion',
    bodyHtml: `<p><b>${atk.name}</b> marches on <b>${terr.name}</b> with <b>${fmtArmy(attack.army)}</b>.</p><p>You have <b>${fmtArmy(defenders)}</b> to hold it${terr.castle ? ', and castle walls to stand behind' : ''}.</p>`,
    buttons: [{
      label: 'Defend the Shire →',
      cls: 'crimson',
      onClick: () => {
        const robinBoost = state.robinBattleBoost || !!attack.stand?.robinBoost;
        state.robinBattleBoost = false;
        startBattle(terr.name, p, atk.name, atk.color, atk.leadership, defenders, attack.army,
          { mode: terr.castle ? 'defend' : 'field', wall: terr.castle ? terr.wallIntegrity : 0, robinBoost, lastStand: terr.homeCastleOf === state.heroId }, settled);
        recordFight();
      }
    }]
  });
}

// ==========================================
// 4. ACTION MINI-GAME LAUNCHERS
// ==========================================
function mountActionStage(controlsHtml, sceneHd, sceneAmiga) {
  settle();
  activeView = 'action';
  mapController = null;
  updateTopBar();
  stage.innerHTML = `
    <div class="action-wrap">
      <div class="scene-hud">
        <div class="hud-cell left"><b></b><span></span><i class="bar"><i></i></i></div>
        <div class="hud-cell mid"><b></b><span></span><i class="bar tug"><i></i></i></div>
        <div class="hud-cell right"><b></b><span></span><i class="bar"><i></i></i></div>
      </div>
      <div class="canvas-stage" id="canvasStage"><canvas id="actionCanvas"></canvas></div>
      <div class="scene-foot">
        <div class="meter" hidden><span></span><div class="track"><i class="zone"></i><i class="fill"></i><i class="mark"></i></div></div>
        <p class="scene-banner" id="sceneBanner" aria-live="polite"></p>
      </div>
      <div class="action-controls" id="actCtrl">${controlsHtml.replace(/ \((A|D|S|Space|Esc)\)/g, '<span class="key">$&</span>')}</div>
    </div>
  `;
  setArt(stage.querySelector('#canvasStage'), sceneHd, sceneAmiga);
  // Keep keyboard focus off the buttons, or Space would press the last one clicked as well as fight.
  stage.querySelector('#actCtrl')?.addEventListener('mousedown', e => e.preventDefault());
  hudCache = {};
  return stage.querySelector('#actionCanvas');
}

let hudCache = {};
function put(key, value, apply) {
  if (hudCache[key] === value) return;
  hudCache[key] = value;
  apply(value);
}

// Scores, health and messages are ordinary page text, so they stay sharp and readable on a phone.
function updateHud(hud) {
  for (const side of ['left', 'mid', 'right']) {
    const cell = stage.querySelector(`.hud-cell.${side}`), d = hud[side];
    if (!cell) return;
    const [title, sub, bar] = cell.children;
    put(`${side}t`, d.title, v => { title.textContent = v; });
    put(`${side}s`, d.sub || '', v => { sub.textContent = v; sub.hidden = !v; });
    const b = d.bar || d.tug;
    put(`${side}b`, b ? `${Math.round((b.v) * 200)}|${b.color || b.a}|${b.b || ''}` : '', v => {
      bar.hidden = !v;
      if (!v) return;
      bar.style.background = b.b || '';
      bar.firstElementChild.style.cssText = `width:${Math.max(0, Math.min(1, b.v)) * 100}%;background:${b.color || b.a}`;
    });
  }
  put('banner', hud.banner, v => { document.getElementById('sceneBanner').textContent = v; });
  const m = hud.meter, el = stage.querySelector('.meter');
  put('meter', m ? `${m.v.toFixed(3)}|${m.lo.toFixed(3)}|${m.hi.toFixed(3)}|${m.label}` : '', v => {
    el.hidden = !v;
    if (!v) return;
    el.children[0].textContent = m.label;
    const [zone, fill, mark] = el.children[1].children;
    zone.style.left = `${m.lo * 100}%`; zone.style.width = `${Math.max(0, m.hi - m.lo) * 100}%`;
    fill.style.width = mark.style.left = `${m.v * 100}%`;
  });
}

function startJoust(playerLord, opponent, stakesText, onComplete) {
  stopAction();
  sound.playTheme('tour');
  const cv = mountActionStage(`
    <button class="gold" id="jCharge">Lower Lance · Charge (Space)</button>
    <span class="ctrl-hint-span">Aim with the mouse, a finger or the arrow keys. Hit his shield, never his horse.</span>
  `, 'joust.jpg', 'charge.png');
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
  `, 'courtyard.jpg', 'sword2.png');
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

function startSiege(playerLord, castleName, defLord, playerArmy, garrison, wallIntegrity, onComplete) {
  stopAction();
  sound.playTheme('siege');
  const cv = mountActionStage(`
    <button class="gold" id="sgBoulder">1 · Boulder</button>
    <button id="sgFire">2 · Fire</button>
    <button id="sgPlague">3 · Plague</button>
    <button id="sgDown">Angle −</button>
    <button id="sgUp">Angle +</button>
    <button class="gold" id="sgLaunch">Hold to Fire (Space)</button>
    <button class="crimson" id="sgStorm">Storm!</button>
    <button id="sgRetreat">Retreat</button>
  `, 'siege.jpg', 'siege.png');
  actionGame = new SiegeGame(cv, {
    castleName, defenderName: defLord.name, defenderColor: defLord.color,
    playerLord, playerArmy, garrison, wallIntegrity, artMode,
    onComplete: res => { stopAction(); onComplete(res); }
  });
  const btn = id => stage.querySelector(id);
  btn('#sgBoulder').onclick = () => actionGame?.setAmmo('boulder');
  btn('#sgFire').onclick = () => actionGame?.setAmmo('fire');
  btn('#sgPlague').onclick = () => actionGame?.setAmmo('disease');
  btn('#sgDown').onclick = () => { actionGame?.tilt(-3); sound.playClick(); };
  btn('#sgUp').onclick = () => { actionGame?.tilt(3); sound.playClick(); };
  const fireBtn = btn('#sgLaunch');
  fireBtn.onpointerdown = e => { e.preventDefault(); sound.init(); actionGame?.beginCharge(); fireBtn.setPointerCapture(e.pointerId); };
  fireBtn.onpointerup = fireBtn.onpointercancel = () => actionGame?.releaseShot();
  stage.querySelector('#sgStorm').onclick = () => { sound.init(); actionGame?.stormNow(); };
  stage.querySelector('#sgRetreat').onclick = () => { sound.init(); actionGame?.retreatSiege(); };
}

function startBattle(territoryName, playerLord, enemyName, enemyColor, enemyLeadership, playerArmy, enemyArmy, { mode = 'field', wall = 0, robinBoost = false, lastStand = false }, onComplete) {
  stopAction();
  sound.playTheme('battle');
  const cv = mountActionStage(`
    <button id="btFerocious">Ferocious Attack</button>
    <button class="gold" id="btStand">Stand &amp; Fight</button>
    <button id="btFlank">Outflank (Knights)</button>
    <button class="crimson" id="btRetreat">Retreat</button>
  `, mode === 'field' ? 'battle.jpg' : 'siege.jpg', mode === 'field' ? 'battle.png' : 'siege.png');
  actionGame = new BattleGame(cv, {
    territoryName, playerLord, enemyName, enemyColor, enemyLeadership,
    playerArmy, enemyArmy, mode, wall, robinBoost, artMode,
    onComplete: res => { stopAction(); onComplete(res); }
  });
  actionGame.lastStand = lastStand; // losing your home castle ends the campaign
  stage.querySelector('#btFerocious').onclick = () => actionGame?.setTactic('ferocious');
  stage.querySelector('#btStand').onclick = () => actionGame?.setTactic('stand');
  stage.querySelector('#btFlank').onclick = () => actionGame?.setTactic('outflank');
  stage.querySelector('#btRetreat').onclick = () => {
    if (lastStand && actionGame && !actionGame.finished) confirmForfeit();
    else actionGame?.setTactic('retreat');
  };
}

// ==========================================
// 5. VICTORY CORONATION / DEFEAT ENDING
// ==========================================
function renderEnding(res) {
  stopAction();
  sound.playTheme(res.victory ? 'victory' : 'defeat');
  clearSave();
  const done = state, s = done.stats;
  state = null; // finished: nothing may write this campaign back to disk
  showModal({
    title: res.victory ? 'Hail, Defender of the Crown!' : 'England Falls to Darkness',
    kicker: res.victory ? `Coronation · ${MONTHS[done.month]} ${done.year}` : `Defeat · ${MONTHS[done.month]} ${done.year}`,
    sceneHd: res.victory ? 'coronation.jpg' : 'title.jpg',
    sceneAmiga: res.victory ? 'closing.png' : 'splash2.png',
    bodyHtml: `
      <p>${res.reason}</p>
      <div class="kpi-grid">
        <div class="kpi"><b>${done.turn}</b><span>Months</span></div>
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

// Keep the buttons in step with the scene, whether an order came from a click or a key.
function syncControls(game) {
  const set = (id, { on, off, text }) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (on !== undefined) put(`${id}on`, on, v => el.classList.toggle('gold', v));
    if (off !== undefined) put(`${id}off`, off, v => { el.disabled = v; });
    if (text !== undefined) put(`${id}tx`, text, v => { el.textContent = v; });
  };
  set('jCharge', { off: game.phase !== 'ready' });
  if (game.ammoStock) {
    set('sgBoulder', { on: game.ammo === 'boulder' });
    set('sgFire', { on: game.ammo === 'fire', off: game.ammoStock.fire <= 0, text: `2 · Fire (${game.ammoStock.fire})` });
    set('sgPlague', { on: game.ammo === 'disease', off: game.ammoStock.disease <= 0, text: `3 · Plague (${game.ammoStock.disease})` });
    set('sgLaunch', { off: game.day > game.maxDays });
  }
  if (game.tactic) {
    set('btFerocious', { on: game.tactic === 'ferocious' });
    set('btStand', { on: game.tactic === 'stand' });
    set('btFlank', { on: game.tactic === 'outflank', off: game.pArmy.knights <= 0 });
  }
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
    if (!paused) cur.step(dt);
    if (actionGame !== cur) return;
    if (ts - fightSavedAt > 1000 || (cur.outcome && !state?.pendingAction?.over)) recordFight();
    cur.render();
    updateHud(cur.getHud());
    syncControls(cur);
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
  setState: s => { state = s; },
  openInvasion,
  renderTitle, renderHeroSelect, renderStrategy, launchQuickPractice
};

document.body.classList.toggle('amiga', artMode === 'amiga');
renderTitle();
rafId = requestAnimationFrame(tick);
