/* Budget – application locale (PWA). Données stockées dans le navigateur (localStorage). v1.1.0 */
(function () {
  'use strict';
  const KEY = 'budget-app-v1';
  const MONTHS = ['Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'];
  const PALETTE = ['#1E3A8A','#2563EB','#60A5FA','#93C5FD','#0EA5E9','#64748B','#94A3B8','#CBD5E1','#3730A3','#0369A1','#7DD3FC','#475569','#6366F1','#A5B4FC','#38BDF8','#334155','#1D4ED8','#0284C7'];
  const TYPES = { fixe: 'Charge fixe', variable: 'Dépense variable', revenu: 'Revenu', epargne: 'Épargne / investissement' };
  const TYPE_TITLES = { fixe: 'Charges fixes', variable: 'Dépenses variables', revenu: 'Revenus', epargne: 'Épargne / investissement' };

  /* ---------- Utilitaires ---------- */
  const $ = s => document.querySelector(s);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const eur = (n, dec) => (Math.round((+n || 0) * (dec ? 100 : 1)) / (dec ? 100 : 1)).toLocaleString('fr-FR', { minimumFractionDigits: dec ? 2 : 0, maximumFractionDigits: dec ? 2 : 0 }) + ' €';
  const num = v => { const n = parseFloat(String(v).replace(/\s/g, '').replace(',', '.')); return isFinite(n) ? n : NaN; };
  const mkey = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  const addM = (k, n) => { const [y, m] = k.split('-').map(Number); return mkey(new Date(y, m - 1 + n, 1)); };
  const mlabel = k => { const [y, m] = k.split('-').map(Number); return MONTHS[m - 1] + ' ' + y; };
  const fr = v => String(v).replace('.', ',');

  /* ---------- État ---------- */
  // Budgets par défaut = synthèse validée (2 530 € nets). Tout est modifiable dans Réglages.
  function defaults() {
    const since = mkey(new Date());
    const c = (name, type, budget, i, provision) => ({ id: uid(), name, type, budget, color: PALETTE[i % PALETTE.length], archived: false, provision: !!provision, since });
    const cats = [
      c('Salaire net', 'revenu', 2530, 1),
      c('Loyer', 'fixe', 765, 0), c('Navigo', 'fixe', 90, 5), c('Salle de sport', 'fixe', 26, 6), c('Assurance auto', 'fixe', 120, 15),
      c('Alimentation (commun)', 'variable', 350, 1), c('Restaurant', 'variable', 150, 2), c('Extra', 'variable', 50, 3),
      c('Habits', 'variable', 80, 4), c('Voyage', 'variable', 150, 12, true), c('Loisirs', 'variable', 50, 10),
      c('Santé', 'variable', 20, 7), c('Cadeaux', 'variable', 30, 13, true), c('Voiture (essence, entretien)', 'variable', 50, 9, true),
      c('Imprévus', 'variable', 30, 11),
      c('Épargne de précaution', 'epargne', 500, 14), c('PEA – ETF CW8', 'epargne', 0, 8)
    ];
    const accounts = [
      { id: uid(), name: 'Épargne de précaution', catId: cats[15].id, goal: 6000, initial: 0 },
      { id: uid(), name: 'PEA – ETF Amundi CW8', catId: cats[16].id, goal: 0, initial: 0 }
    ];
    return { v: 2, onboarded: false, settings: { income: 2530, salaryDay: 25, warn: 0.75, paceTol: 0.10 }, cats, tx: [], accounts, snapshots: [] };
  }
  let S;
  function load() {
    try { S = JSON.parse(localStorage.getItem(KEY)); } catch (e) { S = null; }
    if (!S || !S.cats) S = defaults();
    // Migration douce des données d'une version précédente
    S.tx = S.tx || []; S.accounts = S.accounts || []; S.snapshots = S.snapshots || [];
    const first = S.tx.reduce((a, t) => (!a || t.month < a ? t.month : a), null) || mkey(new Date());
    S.cats.forEach(c => { if (c.provision === undefined) c.provision = false; if (!c.since) c.since = first; });
    if (S.settings.paceTol === undefined) S.settings.paceTol = 0.10;
    if (S.settings.warn === undefined) S.settings.warn = 0.75;
    delete S.settings.saveRate;
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('Enregistrement impossible : stockage plein ou bloqué.'); } }

  const ui = { month: mkey(new Date()), tab: 'home', filter: 'all', sel: null, allAlerts: false };

  /* ---------- Calculs ---------- */
  const cat = id => S.cats.find(c => c.id === id);
  const txOf = m => S.tx.filter(t => t.month === m);
  function spentBy(m) { const o = {}; txOf(m).forEach(t => { o[t.catId] = (o[t.catId] || 0) + t.amount; }); return o; }
  function monthIncome(m) {
    const by = spentBy(m);
    const real = S.cats.filter(c => c.type === 'revenu').reduce((a, c) => a + (by[c.id] || 0), 0);
    return { real, base: real > 0 ? real : S.settings.income };
  }
  function activeCats(types) { return S.cats.filter(c => !c.archived && (!types || types.includes(c.type))); }
  // Normal < seuil (75 %) · Vigilance seuil–100 % · Dépassement > 100 %. Une charge fixe n'alerte qu'en cas de dépassement.
  function status(spent, budget, type) {
    if (budget <= 0) return spent > 0 && type !== 'revenu' ? 'ko' : 'ok';
    const r = spent / budget;
    if (r > 1 + 1e-9) return 'ko';
    if (type === 'fixe') return 'ok';
    return r >= S.settings.warn ? 'wa' : 'ok';
  }
  // Report cumulé des provisions : somme (budget − dépensé) des mois précédents depuis la création
  function carry(c, m) {
    if (!c.provision || !c.since || c.since >= m) return 0;
    let k = c.since, tot = 0, guard = 0;
    while (k < m && guard++ < 600) { tot += (+c.budget || 0) - S.tx.filter(t => t.month === k && t.catId === c.id).reduce((a, t) => a + t.amount, 0); k = addM(k, 1); }
    return tot;
  }
  const available = (c, m) => (+c.budget || 0) + carry(c, m);
  const saveGoal = () => activeCats(['epargne']).reduce((a, c) => a + (+c.budget || 0), 0);
  // Part écoulée du mois (1 = mois passé, 0 = mois futur)
  function monthProgress(m) {
    const now = new Date(), cur = mkey(now);
    if (m < cur) return 1; if (m > cur) return 0;
    return now.getDate() / new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  }
  // Projection des sorties de fin de mois (fixes + variables) pour juger si l'épargne reste atteignable
  function projectedOut(m) {
    const by = spentBy(m), f = monthProgress(m);
    return S.cats.filter(c => c.type === 'fixe' || c.type === 'variable').reduce((a, c) => {
      const s = by[c.id] || 0, b = c.archived ? 0 : (+c.budget || 0);
      if (f >= 1) return a + s;
      if (c.type === 'variable' && !c.provision && f >= 0.25) return a + Math.max(b, s / f);
      return a + Math.max(s, b);
    }, 0);
  }
  function accountBalance(a) {
    const snaps = S.snapshots.filter(s => s.accId === a.id).sort((x, y) => x.ts - y.ts);
    const last = snaps[snaps.length - 1];
    const deposits = S.tx.filter(t => t.catId === a.catId && (!last || t.ts > last.ts)).reduce((s, t) => s + t.amount, 0);
    return (last ? last.balance : (+a.initial || 0)) + deposits;
  }

  /* ---------- Rendu ---------- */
  const view = () => $('#view');
  function render() {
    $('#monthLabel').innerHTML = esc(MONTHS[+ui.month.split('-')[1] - 1]) + ' <span>' + ui.month.split('-')[0] + '</span>';
    document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.tab === ui.tab));
    ({ home: renderHome, moves: renderMoves, savings: renderSavings, settings: renderSettings })[ui.tab]();
  }

  function renderHome() {
    const m = ui.month, by = spentBy(m), inc = monthIncome(m), f = monthProgress(m), isCur = m === mkey(new Date());
    const types = ui.filter === 'all' ? ['fixe', 'variable'] : ['variable'];
    const cats = S.cats.filter(c => types.includes(c.type) && (!c.archived || by[c.id]));
    const av = {}; cats.forEach(c => { av[c.id] = c.archived ? 0 : available(c, m); });
    const spent = cats.reduce((a, c) => a + (by[c.id] || 0), 0);
    const budget = cats.reduce((a, c) => a + av[c.id], 0);
    const left = budget - spent;
    // Rythme global des dépenses courantes (variables hors provisions)
    const cour = activeCats(['variable']).filter(c => !c.provision && c.budget > 0);
    const cS = cour.reduce((a, c) => a + (by[c.id] || 0), 0), cB = cour.reduce((a, c) => a + +c.budget, 0);
    const paceGap = cB ? cS / cB - f : 0;
    const goal = saveGoal(), saved = activeCats(['epargne']).reduce((a, c) => a + (by[c.id] || 0), 0);
    const room = inc.base - projectedOut(m);
    const threatened = goal > 0 && saved < goal && (f >= 1 ? true : room < goal - 0.5);

    let h = '<h1 class="large-title">Budget</h1>';
    h += '<div class="seg" role="tablist" aria-label="Filtre des postes">' +
      '<button type="button" data-action="filter" data-f="all" class="' + (ui.filter === 'all' ? 'on' : '') + '">Tout</button>' +
      '<button type="button" data-action="filter" data-f="var" class="' + (ui.filter === 'var' ? 'on' : '') + '">Variables seulement</button></div>';
    h += '<div class="hero" style="margin-top:10px"><div class="k">' + (left < 0 ? 'Budget dépassé de' : 'Reste à dépenser') + (ui.filter === 'var' ? ' · variables' : '') + '</div>' +
      '<div class="v num" style="color:' + (left < 0 ? 'var(--ko)' : 'inherit') + '">' + eur(Math.abs(left)).replace(' €', '') + '<small>€</small></div>' +
      '<div class="section-f" style="margin:4px 0 0">' + eur(spent) + ' dépensés sur ' + eur(budget) + '</div>' +
      '<div class="progress"><i style="width:' + (budget ? Math.min(100, spent / budget * 100) : 0) + '%;background:' + (spent > budget ? 'var(--ko)' : 'var(--ac)') + '"></i>' +
      (isCur ? '<u class="pace" style="left:calc(' + (f * 100) + '% - 1px)"></u>' : '') + '</div>' +
      '<div class="meta">' +
      (isCur && cB ? '<span class="chip ' + (paceGap > S.settings.paceTol ? 'wa' : 'ok') + '">' + (paceGap > S.settings.paceTol ? 'Rythme : en avance de ' + Math.round(paceGap * 100) + ' pts' : 'Rythme : maîtrisé') + '</span>' : '') +
      (goal > 0 ? '<span class="chip ' + (saved >= goal ? 'ok' : threatened ? 'ko' : 'ac') + '">Épargne ' + eur(goal) + ' : ' + (saved >= goal ? 'atteinte' : threatened ? (f >= 1 ? 'non atteinte' : 'menacée') : 'atteignable') + '</span>' : '') +
      '<span class="chip">Revenu ' + eur(inc.base) + (inc.real ? '' : ' (réf.)') + '</span></div>' +
      (isCur ? '<div class="section-f" style="margin:8px 0 0">Le trait vertical indique où tu devrais en être au jour ' + new Date().getDate() + '.</div>' : '') + '</div>';

    // Donut
    const parts = cats.map(c => ({ c, v: by[c.id] || 0 })).filter(p => p.v > 0).sort((a, b) => b.v - a.v);
    h += '<div class="section-h">Où part l\'argent</div><div class="donut-card">';
    if (!parts.length) h += '<div class="empty">Aucune dépense pour ce mois.<br>Appuie sur <b>+</b> pour commencer.</div>';
    else {
      const R = 15.9155, tot = parts.reduce((a, p) => a + p.v, 0);
      let off = 0, segs = '';
      parts.forEach(p => {
        const pc = p.v / tot * 100, gap = parts.length > 1 ? 0.6 : 0, isSel = ui.sel === p.c.id;
        segs += '<circle class="s" data-sel="' + p.c.id + '" tabindex="0" role="button" aria-label="' + esc(p.c.name) + ' ' + Math.round(pc) + ' %" cx="21" cy="21" r="' + R + '" fill="none" stroke="' + p.c.color + '" stroke-width="' + (isSel ? 5.6 : 4) + '" stroke-dasharray="' + Math.max(pc - gap, 0.1).toFixed(3) + ' ' + (100 - pc + gap).toFixed(3) + '" stroke-dashoffset="' + (-off).toFixed(3) + '" style="opacity:' + (ui.sel && !isSel ? .25 : 1) + '"></circle>';
        off += pc;
      });
      const sp = ui.sel && parts.find(p => p.c.id === ui.sel);
      h += '<div class="donut"><svg viewBox="0 0 42 42" role="img" aria-label="Répartition des dépenses"><circle cx="21" cy="21" r="' + R + '" fill="none" stroke="var(--surface2)" stroke-width="4"></circle>' + segs + '</svg>' +
        '<div class="ctr" aria-live="polite"><div class="v num">' + (sp ? Math.round(sp.v / tot * 100) + ' %' : eur(tot)) + '</div><div class="l">' + (sp ? esc(sp.c.name) + ' · ' + eur(sp.v) : parts.length + ' poste' + (parts.length > 1 ? 's' : '')) + '</div></div></div>';
    }
    h += '</div>';

    // Postes vs budget (les plus consommés en premier)
    const rows = cats.slice().sort((a, b) => ((by[b.id] || 0) / (av[b.id] || 1)) - ((by[a.id] || 0) / (av[a.id] || 1)));
    h += '<div class="section-h">Postes vs budget</div><div class="group">';
    if (!rows.length) h += '<div class="empty">Aucune catégorie.</div>';
    rows.forEach(c => {
      const sp = by[c.id] || 0, b = av[c.id], st = status(sp, b, c.type), mx = Math.max(sp, b, 1), cr = c.provision ? b - (+c.budget || 0) : 0;
      const col = st === 'ko' ? 'var(--ko)' : st === 'wa' ? 'var(--wa)' : c.color;
      h += '<button type="button" class="row with-dot' + (ui.sel && ui.sel !== c.id ? ' dim' : '') + '" data-sel="' + c.id + '"><span class="dot" style="background:' + c.color + '"></span><div class="main">' +
        '<div style="display:flex;justify-content:space-between;gap:8px"><span class="t">' + esc(c.name) + '</span><span class="num" style="white-space:nowrap"><span class="' + (st === 'ko' ? 'amount-ko' : '') + '">' + eur(sp) + '</span> <span style="color:var(--mu);font-size:13px">/ ' + eur(b) + '</span></span></div>' +
        '<div class="bar"><i style="width:' + (sp / mx * 100) + '%;background:' + col + '"></i>' + (b > 0 ? '<u style="left:calc(' + (b / mx * 100) + '% - 1px)"></u>' : '') + '</div>' +
        (c.provision ? '<div class="s">Provision' + (Math.abs(cr) >= 0.5 ? ' · report ' + (cr > 0 ? '+' : '−') + eur(Math.abs(cr)) : '') + '</div>' : '') + '</div></button>';
    });
    h += '</div>';

    // Alertes intelligentes
    const al = [], tol = S.settings.paceTol;
    if (threatened) {
      al.push(f >= 1
        ? { st: 'ko', p: 0, r: 9, t: 'Épargne non atteinte : ' + eur(saved) + ' sur ' + eur(goal), s: 'Il a manqué ' + eur(goal - saved) + ' ce mois-là.' }
        : { st: 'ko', p: 0, r: 9, t: room <= 0 ? 'Épargne menacée : au rythme actuel, il ne resterait rien pour les ' + eur(goal) + ' prévus' : 'Épargne menacée : il ne resterait que ' + eur(room) + ' sur les ' + eur(goal) + ' prévus', s: 'Projection de fin de mois au rythme actuel · déjà versé : ' + eur(saved) });
    }
    activeCats(['fixe', 'variable']).forEach(c => {
      const sp = by[c.id] || 0, b = available(c, m); if (!sp) return;
      const st = status(sp, b, c.type), r = b > 0 ? sp / b : 9;
      if (st === 'ko') { al.push({ st, p: 1, r, t: c.name + ' : +' + eur(sp - Math.max(b, 0)) + ' au-dessus du budget', s: (b > 0 ? Math.round(r * 100) + ' % de ' + eur(b) : 'Aucun budget disponible') + ' · à freiner d\'ici la fin du mois' }); return; }
      if (c.type !== 'variable') return;
      const paceOn = isCur && !c.provision && f < 1 && r - f > tol;
      if (paceOn) al.push({ st: 'wa', p: 2, r: r - f, t: c.name + ' : rythme trop rapide', s: Math.round(r * 100) + ' % consommés au jour ' + new Date().getDate() + ' (' + Math.round(f * 100) + ' % du mois) · à ce rythme : ' + eur(sp / f) });
      else if (st === 'wa') al.push({ st: 'wa', p: 3, r, t: c.name + ' : ' + Math.round(r * 100) + ' % du budget consommé', s: 'Il reste ' + eur(b - sp) + (c.provision ? ' (report inclus)' : '') });
    });
    al.sort((x, y) => x.p - y.p || y.r - x.r);
    const shown = ui.allAlerts ? al : al.slice(0, 3);
    h += '<div class="section-h">Alertes budget' + (al.length > 3 ? '<button type="button" data-action="toggle-alerts">' + (ui.allAlerts ? 'Réduire' : 'Tout voir (' + al.length + ')') + '</button>' : '') + '</div><div class="group">';
    if (!txOf(m).length) h += '<div class="alert"><span class="badge ok">✓</span><div><div class="t">Rien à signaler</div><div class="s">Aucun mouvement saisi pour ' + mlabel(m) + '.</div></div></div>';
    else if (!al.length) h += '<div class="alert"><span class="badge ok">✓</span><div><div class="t">Tous les postes sont dans le budget</div><div class="s">Épargne : ' + eur(saved) + ' sur ' + eur(goal) + '</div></div></div>';
    shown.forEach((a, i) => { h += '<div class="alert"><span class="badge ' + a.st + '">' + String(i + 1).padStart(2, '0') + '</span><div><div class="t">' + esc(a.t) + '</div><div class="s">' + esc(a.s) + '</div></div></div>'; });
    h += '</div>';
    view().innerHTML = h;
  }

  function renderMoves() {
    const m = ui.month, list = txOf(m).sort((a, b) => b.ts - a.ts);
    let h = '<h1 class="large-title">Mouvements</h1>';
    const fx = activeCats(['fixe']);
    h += '<div class="section-h">Charges fixes du mois<span style="text-transform:none;letter-spacing:0">' + fx.filter(c => list.some(t => t.catId === c.id && t.fixed)).length + ' / ' + fx.length + '</span></div><div class="group">';
    if (!fx.length) h += '<div class="empty">Aucune charge fixe. Ajoute-en dans Réglages.</div>';
    fx.forEach(c => {
      const t = list.find(x => x.catId === c.id && x.fixed);
      h += '<button type="button" class="row" data-action="toggle-fixed" data-id="' + c.id + '"><span class="check' + (t ? ' on' : '') + '">' + (t ? '✓' : '') + '</span><div class="main"><div class="t">' + esc(c.name) + '</div></div><div class="r num">' + eur(t ? t.amount : c.budget, true) + '</div></button>';
    });
    h += '</div><div class="section-f">Coche une charge quand elle est prélevée. Pour ajuster le montant, touche-la ensuite dans la liste ci-dessous.</div>';
    h += '<div class="section-h">Saisies · ' + list.length + '</div><div class="group">';
    if (!list.length) h += '<div class="empty">Aucun mouvement pour ' + mlabel(m) + '.</div>';
    list.forEach(t => {
      const c = cat(t.catId) || { name: 'Catégorie supprimée', color: '#999', type: '' };
      const sign = c.type === 'revenu' ? '+' : c.type === 'epargne' ? '→ ' : '−';
      h += '<button type="button" class="row with-dot" data-action="edit-tx" data-id="' + t.id + '"><span class="dot" style="background:' + c.color + '"></span><div class="main"><div class="t">' + esc(c.name) + '</div><div class="s">' + esc(t.note || (t.fixed ? 'Charge fixe' : new Date(t.ts).toLocaleDateString('fr-FR'))) + '</div></div><div class="r num" style="color:' + (c.type === 'revenu' ? 'var(--ok)' : 'inherit') + '">' + sign + eur(t.amount, true) + '</div><span class="chev">›</span></button>';
    });
    h += '</div>';
    view().innerHTML = h;
  }

  function renderSavings() {
    const by = spentBy(ui.month);
    let h = '<h1 class="large-title">Épargne</h1>';
    const total = S.accounts.reduce((a, x) => a + accountBalance(x), 0);
    h += '<div class="hero" style="margin-bottom:14px"><div class="k">Total épargné</div><div class="v num">' + eur(total).replace(' €', '') + '<small>€</small></div></div>';
    if (!S.accounts.length) h += '<div class="empty">Aucun compte. Crée ton premier compteur.</div>';
    S.accounts.forEach(a => {
      const bal = accountBalance(a), c = cat(a.catId), dep = c ? (by[c.id] || 0) : 0, tgt = c ? +c.budget || 0 : 0;
      h += '<div class="acc"><div class="k"><span>' + esc(a.name) + '</span><button type="button" style="border:none;background:none;color:var(--ac);font-size:15px" data-action="edit-acc" data-id="' + a.id + '">Modifier</button></div>' +
        '<div class="v num">' + eur(bal) + '</div>';
      if (+a.goal > 0) h += '<div class="progress"><i style="width:' + Math.min(100, bal / a.goal * 100) + '%;background:var(--ok)"></i></div><div class="section-f" style="margin:8px 0 0">' + Math.round(bal / a.goal * 100) + ' % de l\'objectif de ' + eur(a.goal) + '</div>';
      h += '<div class="section-f" style="margin:6px 0 0">Versé en ' + mlabel(ui.month) + ' : <b class="num" style="color:' + (tgt > 0 && dep >= tgt ? 'var(--ok)' : 'var(--ink)') + '">' + eur(dep) + '</b>' + (tgt > 0 ? ' / ' + eur(tgt) : ' · pas de versement mensuel prévu') + '</div>' +
        '<div class="actions"><button type="button" class="btn" data-action="deposit" data-id="' + a.id + '">+ Versement</button><button type="button" class="btn plain" data-action="snapshot" data-id="' + a.id + '">Mettre à jour le solde</button></div></div>';
    });
    h += '<button type="button" class="btn plain" style="width:100%" data-action="edit-acc" data-id="">+ Nouveau compte</button>';
    h += '<div class="section-f">« Versement » = argent sorti du budget du mois (compte dans l\'objectif d\'épargne). « Mettre à jour le solde » = valeur réelle constatée (ex. valorisation du PEA), sans effet sur le budget.</div>';
    view().innerHTML = h;
  }

  function renderSettings() {
    const st = S.settings;
    let h = '<h1 class="large-title">Réglages</h1>';
    h += '<div class="section-h">Budget</div><div class="group">' +
      fieldBtn('set-income', 'Revenu de référence', eur(st.income)) +
      fieldBtn('set-salaryday', 'Salaire → mois suivant dès le', 'le ' + st.salaryDay) +
      fieldBtn('set-warn', 'Seuil de vigilance', Math.round(st.warn * 100) + ' %') +
      fieldBtn('set-pace', 'Tolérance de rythme', '+' + Math.round(st.paceTol * 100) + ' pts') + '</div>';
    const g = saveGoal(), fx = activeCats(['fixe']).reduce((a, c) => a + +c.budget, 0), vr = activeCats(['variable']).reduce((a, c) => a + +c.budget, 0), mg = st.income - fx - vr - g;
    const pc = v => st.income ? ' · ' + fr(Math.round(v / st.income * 1000) / 10) + ' %' : '';
    const line = (l, v, extra) => '<div class="row"><div class="main"><div class="t"' + (extra ? ' style="font-weight:600"' : '') + '>' + l + '</div></div><div class="r num"' + (extra ? ' style="font-weight:600;color:' + extra + '"' : '') + '>' + eur(v) + '<span class="s" style="color:var(--mu);font-weight:400">' + pc(v) + '</span></div></div>';
    h += '<div class="section-h">Répartition prévue</div><div class="group">' + line('Charges fixes', fx) + line('Dépenses variables', vr) + line('Épargne (objectif)', g) +
      line('Marge non affectée', mg, mg < 0 ? 'var(--ko)' : mg < 100 ? 'var(--wa)' : 'var(--ok)') + '</div>' +
      '<div class="section-f">Sur le revenu de référence. L\'objectif d\'épargne = somme des budgets des catégories Épargne.</div>';
    Object.keys(TYPES).forEach(type => {
      const list = S.cats.filter(c => c.type === type && !c.archived);
      h += '<div class="section-h">' + TYPE_TITLES[type] + '<button type="button" data-action="edit-cat" data-id="" data-type="' + type + '">Ajouter</button></div><div class="group">';
      if (!list.length) h += '<div class="row"><div class="main s">Aucune catégorie</div></div>';
      list.forEach(c => { h += '<button type="button" class="row with-dot" data-action="edit-cat" data-id="' + c.id + '"><span class="dot" style="background:' + c.color + '"></span><div class="main"><div class="t">' + esc(c.name) + '</div>' + (c.provision ? '<div class="s">Provision · report actif</div>' : '') + '</div><div class="r num s">' + eur(c.budget) + '</div><span class="chev">›</span></button>'; });
      h += '</div>';
    });
    const arch = S.cats.filter(c => c.archived);
    if (arch.length) { h += '<div class="section-h">Archivées</div><div class="group">'; arch.forEach(c => { h += '<button type="button" class="row with-dot" data-action="edit-cat" data-id="' + c.id + '"><span class="dot" style="background:' + c.color + ';opacity:.4"></span><div class="main"><div class="t" style="color:var(--mu)">' + esc(c.name) + '</div></div><span class="chev">›</span></button>'; }); h += '</div>'; }
    h += '<div class="section-h">Données</div><div class="group">' +
      fieldBtn('export-json', 'Exporter une sauvegarde', '.json') + fieldBtn('import-json', 'Importer une sauvegarde', '') +
      fieldBtn('export-csv', 'Exporter les mouvements', '.csv (Excel)') + '</div>' +
      '<div class="section-f">Les données restent sur cet appareil. Fais une sauvegarde régulière (ex. une fois par mois) et garde le fichier dans ton cloud perso.</div>' +
      '<div class="group" style="margin-top:18px">' + fieldBtn('reset', '<span style="color:var(--ko)">Tout effacer</span>', '') + '</div>' +
      '<div class="section-f" style="text-align:center;margin-top:18px">Budget · v1.1.0</div>' +
      '<input type="file" id="importFile" accept="application/json,.json" hidden>';
    view().innerHTML = h;
  }
  const fieldBtn = (action, label, value) => '<button type="button" class="row" data-action="' + action + '"><div class="main"><div class="t">' + label + '</div></div><div class="r s num">' + esc(value) + '</div><span class="chev">›</span></button>';

  /* ---------- Feuilles (bottom sheets) ---------- */
  function openSheet(html, mount) {
    const sh = $('#sheet'); sh.innerHTML = '<div class="grab"></div>' + html; $('#sheetBackdrop').hidden = false;
    if (mount) mount(sh);
    const f = sh.querySelector('[autofocus]'); if (f) setTimeout(() => f.focus(), 60);
  }
  function closeSheet() { $('#sheetBackdrop').hidden = true; $('#sheet').innerHTML = ''; }
  const head = (title, okLabel) => '<div class="sheet-head"><button type="button" data-action="close">Annuler</button><h2>' + title + '</h2><button type="submit" form="sf" style="font-weight:600">' + (okLabel || 'OK') + '</button></div>';

  function usageOrder() {
    const cnt = {}; S.tx.slice(-300).forEach(t => { cnt[t.catId] = (cnt[t.catId] || 0) + 1; });
    const rank = { variable: 0, revenu: 1, epargne: 2, fixe: 3 };
    return activeCats().sort((a, b) => (rank[a.type] - rank[b.type]) || ((cnt[b.id] || 0) - (cnt[a.id] || 0)));
  }
  function defaultMonthFor(c) {
    const now = new Date();
    if (c && c.type === 'revenu' && ui.month === mkey(now) && now.getDate() >= S.settings.salaryDay) return addM(ui.month, 1);
    return ui.month;
  }

  function txSheet(tx, preset) {
    const isNew = !tx;
    let sel = tx ? tx.catId : (preset || null);
    const cats = usageOrder();
    if (tx && !cats.find(c => c.id === tx.catId) && cat(tx.catId)) cats.push(cat(tx.catId));
    const months = [-1, 0, 1, 2].map(n => addM(ui.month, n));
    if (tx && !months.includes(tx.month)) months.unshift(tx.month);
    openSheet(head(isNew ? 'Nouveau mouvement' : 'Modifier', isNew ? 'Ajouter' : 'Enregistrer') +
      '<form id="sf" novalidate><div class="amount-wrap"><input class="amount-input num" id="fAmt" inputmode="decimal" placeholder="0" autocomplete="off" aria-label="Montant en euros" value="' + (tx ? fr(tx.amount) : '') + '" autofocus><div class="cur">euros</div></div>' +
      '<div class="section-h">Catégorie</div><div class="cat-chips" id="fCats">' + cats.map(c => '<button type="button" class="cat-chip' + (c.id === sel ? ' on' : '') + '" data-cat="' + c.id + '"><span class="dot" style="background:' + c.color + '"></span>' + esc(c.name) + '</button>').join('') + '</div>' +
      '<div class="section-h">Détails</div><div class="group"><div class="field"><label for="fMonth">Mois budgétaire</label><select id="fMonth">' + months.map(k => '<option value="' + k + '">' + mlabel(k) + '</option>').join('') + '</select></div>' +
      '<div class="field"><label for="fNote">Note</label><input id="fNote" maxlength="60" placeholder="Facultatif" value="' + esc(tx ? tx.note : '') + '"></div></div>' +
      '<div class="hint" id="fHint"></div><div class="err" id="fErr" aria-live="polite"></div>' +
      (isNew ? '' : '<button type="button" class="btn danger" style="width:100%;margin-top:8px" data-action="del-tx" data-id="' + tx.id + '">Supprimer</button>') + '</form>',
      sh => {
        const msel = sh.querySelector('#fMonth');
        const setMonth = () => { msel.value = tx ? tx.month : defaultMonthFor(cat(sel)); const c = cat(sel); sh.querySelector('#fHint').textContent = c && c.type === 'revenu' ? 'Un salaire reçu à partir du ' + S.settings.salaryDay + ' est rattaché par défaut au mois suivant.' : ''; };
        setMonth();
        sh.querySelector('#fCats').addEventListener('click', e => {
          const b = e.target.closest('[data-cat]'); if (!b) return;
          sel = b.dataset.cat; sh.querySelectorAll('.cat-chip').forEach(x => x.classList.toggle('on', x === b));
          if (isNew) setMonth();
          const c = cat(sel), a = sh.querySelector('#fAmt');
          if (isNew && !a.value && c && (c.type === 'fixe' || c.type === 'revenu' || c.type === 'epargne') && c.budget) a.value = fr(c.budget);
        });
        sh.querySelector('#sf').addEventListener('submit', e => {
          e.preventDefault();
          const amt = num(sh.querySelector('#fAmt').value), err = sh.querySelector('#fErr');
          if (!(amt > 0) || amt > 1e7) { err.textContent = 'Saisis un montant positif.'; return; }
          if (!sel || !cat(sel)) { err.textContent = 'Choisis une catégorie.'; return; }
          const data = { amount: Math.round(amt * 100) / 100, catId: sel, month: msel.value, note: sh.querySelector('#fNote').value.trim().slice(0, 60) };
          if (isNew) S.tx.push(Object.assign({ id: uid(), ts: Date.now(), fixed: false }, data));
          else Object.assign(tx, data);
          save(); closeSheet(); render(); toast(isNew ? 'Ajouté à ' + mlabel(data.month) : 'Modifié');
        });
      });
  }

  function catSheet(c, type) {
    const isNew = !c;
    const d = c || { name: '', type: type || 'variable', budget: 0, color: PALETTE[S.cats.length % PALETTE.length], provision: false };
    const used = c ? S.tx.filter(t => t.catId === c.id).length : 0;
    openSheet(head(isNew ? 'Nouvelle catégorie' : 'Catégorie', 'Enregistrer') +
      '<form id="sf" novalidate><div class="group">' +
      '<div class="field"><label for="cName">Nom</label><input id="cName" maxlength="40" value="' + esc(d.name) + '" placeholder="Ex. Téléphone" autofocus></div>' +
      '<div class="field"><label for="cType">Type</label><select id="cType">' + Object.keys(TYPES).map(k => '<option value="' + k + '"' + (k === d.type ? ' selected' : '') + '>' + TYPES[k] + '</option>').join('') + '</select></div>' +
      '<div class="field"><label for="cBudget">Budget mensuel (€)</label><input id="cBudget" inputmode="decimal" value="' + fr(d.budget) + '"></div>' +
      '<div class="field"><label for="cColor">Couleur</label><input type="color" id="cColor" value="' + d.color + '"></div>' +
      '<div class="field"><label for="cProv">Provision</label><input type="checkbox" id="cProv"' + (d.provision ? ' checked' : '') + '></div></div>' +
      '<div class="hint">Provision (ex. Voyage, Cadeaux) : le budget non dépensé est reporté sur les mois suivants, et le poste est exclu des alertes de rythme.</div>' +
      '<div class="hint">Pour une catégorie « Épargne », un compteur est créé automatiquement dans l\'onglet Épargne.</div><div class="err" id="cErr" aria-live="polite"></div>' +
      (isNew ? '' : '<button type="button" class="btn plain" style="width:100%;margin-top:8px" data-action="archive-cat" data-id="' + c.id + '">' + (c.archived ? 'Réactiver' : 'Archiver') + '</button>' +
        (used ? '<div class="hint" style="text-align:center">' + used + ' mouvement(s) liés : archiver plutôt que supprimer.</div>' : '<button type="button" class="btn danger" style="width:100%;margin-top:8px" data-action="del-cat" data-id="' + c.id + '">Supprimer</button>')) + '</form>',
      sh => sh.querySelector('#sf').addEventListener('submit', e => {
        e.preventDefault();
        const name = sh.querySelector('#cName').value.trim(), b = num(sh.querySelector('#cBudget').value), err = sh.querySelector('#cErr');
        if (!name) { err.textContent = 'Donne un nom à la catégorie.'; return; }
        if (S.cats.some(x => x !== c && x.name.toLowerCase() === name.toLowerCase())) { err.textContent = 'Ce nom existe déjà.'; return; }
        if (!(b >= 0)) { err.textContent = 'Budget invalide (0 ou plus).'; return; }
        const data = { name, type: sh.querySelector('#cType').value, budget: Math.round(b * 100) / 100, color: sh.querySelector('#cColor').value, provision: sh.querySelector('#cProv').checked };
        if (isNew) { const nc = Object.assign({ id: uid(), archived: false, since: mkey(new Date()) }, data); S.cats.push(nc); if (nc.type === 'epargne') S.accounts.push({ id: uid(), name: nc.name, catId: nc.id, goal: 0, initial: 0 }); }
        else { Object.assign(c, data); if (c.type === 'epargne' && !S.accounts.some(a => a.catId === c.id)) S.accounts.push({ id: uid(), name: c.name, catId: c.id, goal: 0, initial: 0 }); }
        save(); closeSheet(); render(); toast('Catégorie enregistrée');
      }));
  }

  function accSheet(a) {
    const isNew = !a, c = a && cat(a.catId);
    openSheet(head(isNew ? 'Nouveau compte' : 'Compte', 'Enregistrer') +
      '<form id="sf" novalidate><div class="group">' +
      '<div class="field"><label for="aName">Nom</label><input id="aName" maxlength="40" value="' + esc(a ? a.name : '') + '" placeholder="Ex. Livret A" autofocus></div>' +
      '<div class="field"><label for="aInit">Solde de départ (€)</label><input id="aInit" inputmode="decimal" value="' + fr(a ? a.initial : 0) + '"></div>' +
      '<div class="field"><label for="aGoal">Objectif (€, 0 = aucun)</label><input id="aGoal" inputmode="decimal" value="' + fr(a ? a.goal : 0) + '"></div>' +
      '<div class="field"><label for="aBudget">Versement mensuel cible (€)</label><input id="aBudget" inputmode="decimal" value="' + fr(c ? c.budget : 0) + '"></div></div>' +
      '<div class="err" id="aErr" aria-live="polite"></div>' +
      (isNew ? '' : '<button type="button" class="btn danger" style="width:100%;margin-top:8px" data-action="del-acc" data-id="' + a.id + '">Supprimer le compteur</button><div class="hint" style="text-align:center">La catégorie liée sera archivée, l\'historique est conservé.</div>') + '</form>',
      sh => sh.querySelector('#sf').addEventListener('submit', e => {
        e.preventDefault();
        const name = sh.querySelector('#aName').value.trim(), init = num(sh.querySelector('#aInit').value), goal = num(sh.querySelector('#aGoal').value), bud = num(sh.querySelector('#aBudget').value), err = sh.querySelector('#aErr');
        if (!name) { err.textContent = 'Donne un nom au compte.'; return; }
        if (!(init >= 0) || !(goal >= 0) || !(bud >= 0)) { err.textContent = 'Montants invalides (0 ou plus).'; return; }
        if (isNew) {
          if (S.cats.some(x => x.name.toLowerCase() === name.toLowerCase())) { err.textContent = 'Une catégorie porte déjà ce nom.'; return; }
          const nc = { id: uid(), name, type: 'epargne', budget: bud, color: PALETTE[S.cats.length % PALETTE.length], archived: false, provision: false, since: mkey(new Date()) };
          S.cats.push(nc); S.accounts.push({ id: uid(), name, catId: nc.id, goal, initial: init });
        } else { Object.assign(a, { name, goal, initial: init }); if (c) c.budget = bud; }
        save(); closeSheet(); render(); toast('Compte enregistré');
      }));
  }

  function snapshotSheet(a) {
    openSheet(head('Solde constaté', 'Enregistrer') +
      '<form id="sf" novalidate><div class="amount-wrap"><input class="amount-input num" id="sAmt" inputmode="decimal" placeholder="0" value="' + fr(Math.round(accountBalance(a) * 100) / 100) + '" autofocus><div class="cur">' + esc(a.name) + ' · solde réel aujourd\'hui</div></div>' +
      '<div class="hint">Remplace le solde calculé par la valeur réelle (ex. valorisation du PEA). Les versements suivants s\'y ajouteront. Aucun effet sur le budget du mois.</div><div class="err" id="sErr"></div></form>',
      sh => sh.querySelector('#sf').addEventListener('submit', e => {
        e.preventDefault(); const v = num(sh.querySelector('#sAmt').value);
        if (!(v >= 0)) { sh.querySelector('#sErr').textContent = 'Saisis un solde positif ou nul.'; return; }
        S.snapshots.push({ id: uid(), accId: a.id, balance: Math.round(v * 100) / 100, ts: Date.now() }); save(); closeSheet(); render(); toast('Solde mis à jour');
      }));
  }

  function valueSheet(title, current, hint, unit, apply, validate) {
    openSheet(head(title, 'OK') + '<form id="sf" novalidate><div class="amount-wrap"><input class="amount-input num" id="vIn" inputmode="decimal" value="' + current + '" autofocus><div class="cur">' + unit + '</div></div><div class="hint">' + hint + '</div><div class="err" id="vErr"></div></form>',
      sh => sh.querySelector('#sf').addEventListener('submit', e => {
        e.preventDefault(); const v = num(sh.querySelector('#vIn').value), m = validate(v);
        if (m) { sh.querySelector('#vErr').textContent = m; return; }
        apply(v); save(); closeSheet(); render();
      }));
  }

  function onboarding() {
    let step = 0;
    const steps = [
      () => '<h2 style="font-size:28px;margin:8px 0 6px">Bienvenue 👋</h2><p class="hint" style="margin:0 0 16px">Trois réglages rapides. Tout reste modifiable ensuite dans Réglages.</p><div class="amount-wrap"><input class="amount-input num" id="oInc" inputmode="decimal" value="' + fr(S.settings.income) + '" autofocus><div class="cur">Revenu net mensuel</div></div><div class="err" id="oErr"></div>',
      () => '<h2 style="font-size:22px;margin:8px 0 12px">Tes catégories</h2><div class="group">' + activeCats().map(c => '<div class="row with-dot"><span class="dot" style="background:' + c.color + '"></span><div class="main"><div class="t">' + esc(c.name) + '</div><div class="s">' + TYPES[c.type] + (c.provision ? ' · provision' : '') + '</div></div><div class="r num s">' + eur(c.budget) + '</div></div>').join('') + '</div><p class="hint">Budgets issus de ta synthèse. Voyage, Cadeaux et Voiture sont des provisions : le non-dépensé est reporté. Tout est modifiable dans Réglages.</p>',
      () => '<h2 style="font-size:22px;margin:8px 0 12px">Tes compteurs d\'épargne</h2><div class="group">' + S.accounts.map(a => '<div class="row"><div class="main"><div class="t">' + esc(a.name) + '</div><div class="s">Objectif : ' + (a.goal ? eur(a.goal) : 'aucun') + '</div></div></div>').join('') + '</div><p class="hint">Saisis tes soldes actuels via « Mettre à jour le solde » dans l\'onglet Épargne.</p>'
    ];
    const draw = () => openSheet('<form id="sf" novalidate><div style="display:flex;justify-content:center;gap:6px;margin-bottom:8px">' + steps.map((_, i) => '<span style="width:' + (i === step ? 18 : 6) + 'px;height:6px;border-radius:3px;background:' + (i === step ? 'var(--ac)' : 'var(--sep)') + '"></span>').join('') + '</div>' + steps[step]() + '<button type="submit" class="btn primary" style="width:100%;margin-top:18px">' + (step < 2 ? 'Continuer' : 'Commencer') + '</button></form>',
      sh => sh.querySelector('#sf').addEventListener('submit', e => {
        e.preventDefault();
        if (step === 0) { const v = num(sh.querySelector('#oInc').value); if (!(v > 0)) { sh.querySelector('#oErr').textContent = 'Saisis un revenu positif.'; return; } S.settings.income = v; const sal = S.cats.find(c => c.type === 'revenu'); if (sal) sal.budget = v; }
        if (step < 2) { step++; draw(); } else { S.onboarded = true; save(); closeSheet(); render(); }
      }));
    draw();
  }

  /* ---------- Export / import ---------- */
  function download(name, content, type) {
    const blob = new Blob([content], { type }), url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
  function exportCSV() {
    const q = s => '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"';
    const lines = ['Mois budgétaire;Catégorie;Type;Montant;Note;Saisi le'];
    S.tx.slice().sort((a, b) => a.month.localeCompare(b.month) || a.ts - b.ts).forEach(t => { const c = cat(t.catId) || {}; lines.push([t.month, q(c.name), q(TYPES[c.type] || ''), fr(t.amount), q(t.note), new Date(t.ts).toLocaleDateString('fr-FR')].join(';')); });
    download('budget-mouvements-' + mkey(new Date()) + '.csv', '\ufeff' + lines.join('\r\n'), 'text/csv;charset=utf-8');
  }
  function importJSON(file) {
    const r = new FileReader();
    r.onload = () => {
      try {
        const d = JSON.parse(r.result);
        if (!d || !Array.isArray(d.cats) || !Array.isArray(d.tx) || !d.settings) throw new Error();
        if (!confirm('Remplacer les données actuelles par cette sauvegarde ?')) return;
        localStorage.setItem(KEY, JSON.stringify(Object.assign(d, { onboarded: true })));
        load(); save(); render(); toast('Sauvegarde importée');
      } catch (e) { toast('Fichier de sauvegarde invalide'); }
    };
    r.readAsText(file);
  }

  /* ---------- Événements ---------- */
  let toastT;
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2200); }

  document.addEventListener('click', e => {
    const tab = e.target.closest('[data-tab]');
    if (tab) { ui.tab = tab.dataset.tab; ui.sel = null; render(); window.scrollTo(0, 0); return; }
    if (e.target.id === 'sheetBackdrop') { closeSheet(); return; }
    const selEl = e.target.closest('[data-sel]');
    if (selEl && ui.tab === 'home') { ui.sel = ui.sel === selEl.dataset.sel ? null : selEl.dataset.sel; renderHome(); return; }
    const b = e.target.closest('[data-action]'); if (!b) return;
    const id = b.dataset.id, A = b.dataset.action;
    switch (A) {
      case 'month-prev': ui.month = addM(ui.month, -1); ui.sel = null; render(); break;
      case 'month-next': ui.month = addM(ui.month, 1); ui.sel = null; render(); break;
      case 'filter': ui.filter = b.dataset.f; ui.sel = null; renderHome(); break;
      case 'toggle-alerts': ui.allAlerts = !ui.allAlerts; renderHome(); break;
      case 'add': txSheet(null); break;
      case 'close': closeSheet(); break;
      case 'edit-tx': txSheet(S.tx.find(t => t.id === id)); break;
      case 'del-tx': if (confirm('Supprimer ce mouvement ?')) { S.tx = S.tx.filter(t => t.id !== id); save(); closeSheet(); render(); toast('Supprimé'); } break;
      case 'toggle-fixed': {
        const ex = S.tx.find(t => t.month === ui.month && t.catId === id && t.fixed);
        if (ex) S.tx = S.tx.filter(t => t !== ex);
        else { const c = cat(id); S.tx.push({ id: uid(), ts: Date.now(), fixed: true, catId: id, month: ui.month, amount: +c.budget || 0, note: 'Charge fixe' }); }
        save(); renderMoves(); break;
      }
      case 'edit-cat': catSheet(id ? cat(id) : null, b.dataset.type); break;
      case 'archive-cat': { const c = cat(id); c.archived = !c.archived; save(); closeSheet(); render(); toast(c.archived ? 'Catégorie archivée' : 'Catégorie réactivée'); break; }
      case 'del-cat': if (confirm('Supprimer définitivement cette catégorie ?')) { S.cats = S.cats.filter(c => c.id !== id); S.accounts = S.accounts.filter(a => a.catId !== id); save(); closeSheet(); render(); } break;
      case 'edit-acc': accSheet(id ? S.accounts.find(a => a.id === id) : null); break;
      case 'del-acc': if (confirm('Supprimer ce compteur ?')) { const a = S.accounts.find(x => x.id === id); const c = a && cat(a.catId); if (c) c.archived = true; S.accounts = S.accounts.filter(x => x.id !== id); S.snapshots = S.snapshots.filter(s => s.accId !== id); save(); closeSheet(); render(); } break;
      case 'deposit': { const a = S.accounts.find(x => x.id === id); txSheet(null, a && a.catId); break; }
      case 'snapshot': snapshotSheet(S.accounts.find(x => x.id === id)); break;
      case 'set-income': valueSheet('Revenu de référence', fr(S.settings.income), 'Utilisé quand aucun revenu n\'est saisi pour le mois.', 'euros / mois', v => { S.settings.income = v; }, v => v > 0 ? '' : 'Montant positif attendu.'); break;
      case 'set-salaryday': valueSheet('Jour de bascule du salaire', S.settings.salaryDay, 'Un revenu saisi à partir de ce jour est proposé sur le mois suivant.', 'jour du mois (1–31)', v => { S.settings.salaryDay = Math.round(v); }, v => v >= 1 && v <= 31 ? '' : 'Entre 1 et 31.'); break;
      case 'set-warn': valueSheet('Seuil de vigilance', Math.round(S.settings.warn * 100), 'Un poste variable passe en vigilance (orange) à partir de ce % de son budget ; au-delà de 100 % il est en dépassement (rouge).', '%', v => { S.settings.warn = v / 100; }, v => v >= 50 && v <= 100 ? '' : 'Entre 50 et 100.'); break;
      case 'set-pace': valueSheet('Tolérance de rythme', Math.round(S.settings.paceTol * 100), 'Alerte « rythme trop rapide » quand la part consommée d\'un poste courant dépasse la part écoulée du mois de plus de ce nombre de points. Les provisions ne sont pas concernées.', 'points', v => { S.settings.paceTol = v / 100; }, v => v >= 0 && v <= 50 ? '' : 'Entre 0 et 50.'); break;
      case 'export-json': download('budget-sauvegarde-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(S, null, 1), 'application/json'); toast('Sauvegarde exportée'); break;
      case 'import-json': $('#importFile').click(); break;
      case 'export-csv': exportCSV(); toast('CSV exporté'); break;
      case 'reset': if (confirm('Effacer toutes les données de cet appareil ? Pense à exporter une sauvegarde avant.')) { localStorage.removeItem(KEY); load(); save(); render(); onboarding(); } break;
    }
  });
  document.addEventListener('change', e => { if (e.target.id === 'importFile' && e.target.files[0]) importJSON(e.target.files[0]); });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !$('#sheetBackdrop').hidden) closeSheet();
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('circle[data-sel]')) { e.preventDefault(); e.target.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
  });

  /* ---------- Démarrage ---------- */
  load(); render();
  if (!S.onboarded) onboarding();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
  window.__budget = { get state() { return S; }, ui, render };
})();
