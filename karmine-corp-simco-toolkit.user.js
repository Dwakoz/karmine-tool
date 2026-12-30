// ==UserScript==
// @name         FoxTool (bêta)
// @namespace    https://github.com/Dwakoz
// @version      1.38.1
// @description  Extension communautaire pour Sim Companies, développée par le joueur TAMED FOX. Calculateur XP, badges VWAP, prix du marché, bloc-notes, calculatrice et personnalisation.
// @author       TAMED FOX
// @match        https://www.simcompanies.com/*
// @match        https://simcompanies.com/*
// @icon         https://www.simcompanies.com/favicon.ico
// @updateURL    https://github.com/Dwakoz/karmine-tool/raw/refs/heads/main/karmine-corp-simco-toolkit.user.js
// @downloadURL  https://github.com/Dwakoz/karmine-tool/raw/refs/heads/main/karmine-corp-simco-toolkit.user.js
// @grant        GM_xmlhttpRequest
// @grant        GM_info
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addValueChangeListener
// @connect      api.simcotools.com
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  if (window.__kcSimcoToolkitLoaded) return;
  window.__kcSimcoToolkitLoaded = true;

  // Lu depuis l'en-tête @version du script (via GM_info) plutôt que
  // dupliqué en dur ici — une seule source de vérité pour le numéro de
  // version, utilisée par le changelog intégré.
  const CURRENT_SCRIPT_VERSION =
    (typeof GM_info !== 'undefined' && GM_info.script && GM_info.script.version) || null;

  // Rempli après le premier appel réussi à auth-data (voir refreshXpData) et
  // réutilisé par tous les modules ayant besoin du realm — jamais redemandé
  // en boucle, pour respecter la limite d'1 requête/5 min du guide officiel.
  let currentRealmId = null;

  // Liste des modules du menu. On y ajoutera une entrée à chaque nouvel
  // outil développé. Fonction (pas une constante) car les libellés
  // dépendent de la langue choisie — réévalués à chaque reconstruction du
  // menu (au démarrage, et après un changement de langue).
  function getMenuItems() {
    const tool = (id, labelKey, panelId, refresh) => ({
      id,
      label: t(labelKey),
      panelId,
      // Un second choix du même outil le referme : rien à rafraîchir dans ce cas.
      onSelect: () => {
        if (openPanel(panelId) && refresh) refresh();
      },
    });
    const items = [
      tool('home', 'menu.home', 'kc-home-panel', refreshHome),
      tool('moderators', 'menu.moderators', 'kc-moderators-panel'),
      tool('external-tools', 'menu.externalTools', 'kc-externaltools-panel'),
      tool('market-events', 'menu.events', 'kc-events-panel', refreshMarketEvents),
      tool('buildings', 'menu.buildings', 'kc-buildings-panel', refreshBuildingsPanel),
      tool('realm-stats', 'menu.realmStats', 'kc-realmstats-panel', refreshRealmStats),
      tool('seasons', 'menu.seasons', 'kc-seasons-panel'),
      tool('market-prices', 'menu.prices', 'kc-prices-panel', refreshMarketPrices),
      tool('margin', 'menu.margin', 'kc-margin-panel', refreshMarginPanel),
      tool('notes', 'menu.notes', 'kc-notes-panel', renderNotesPanel),
      {
        id: 'calculator',
        label: t('menu.calculator'),
        onSelect: () => {
          closeAllPanels();
          toggleCalc();
        },
      },
      tool('customization', 'menu.customization', 'kc-customization-panel'),
      tool('options', 'menu.options', 'kc-options-panel'),
      tool('changelog', 'menu.changelog', 'kc-changelog-panel', renderChangelogPanel),
    ];
    // Bouton XP masqué : le calculateur reste accessible depuis le menu
    // (entrée ajoutée seulement dans ce cas, pour ne pas changer l'ordre habituel).
    if (!loadSettings().showXpButton) {
      const afterBuildings = items.findIndex((item) => item.id === 'buildings') + 1;
      items.splice(afterBuildings, 0, tool('xp', 'xp.title', 'kc-xp-panel', refreshXpData));
    }
    return items;
  }

  // --- Paramètres persistants ---
  //
  // L'outil est destiné à toute la communauté, pas seulement aux joueurs
  // restaurant : les fonctionnalités spécifiques à un type de business
  // (ex. tag "Ingrédient restaurant") ne doivent s'afficher que si le
  // joueur l'active lui-même dans les Options. Désactivé par défaut.
  const SETTINGS_KEY = 'kc_settings_v1';
  const DEFAULT_SETTINGS = {
    language: 'fr',
    hasRestaurants: false,
    colorFilterEnabled: false,
    colorFilterHue: 0,
    faviconEnabled: false,
    chatColorsEnabled: false,
    chatOwnBubbleColor: '#1E749C',
    chatOwnTextColor: '#CCCCCC',
    chatConversationBgColor: '#222222',
    chatOtherBubbleColor: '#333333',
    chatOtherBubbleTextColor: '#F2F2F2',
    chatSenderNameColor: '#777777',
    chatTimestampColor: '#777777',
    chatSectionHeaderColor: '#F2F2F2',
    chatScrollbarColor: '#E8A33D',
    chatInputBgColor: '#333333',
    chatInputTextColor: '#FFFFFF',
    resourceTickerScrollbarColor: '#3C8CB6',
    pageBgColor: '#333333',
    // Opacité (0-100) de chaque couleur ci-dessus — 100 = opaque, comme avant.
    chatOwnBubbleColorAlpha: 100,
    chatOwnTextColorAlpha: 100,
    chatConversationBgColorAlpha: 100,
    chatOtherBubbleColorAlpha: 100,
    chatOtherBubbleTextColorAlpha: 100,
    chatSenderNameColorAlpha: 100,
    chatTimestampColorAlpha: 100,
    chatSectionHeaderColorAlpha: 100,
    chatScrollbarColorAlpha: 100,
    chatInputBgColorAlpha: 100,
    chatInputTextColorAlpha: 100,
    resourceTickerScrollbarColorAlpha: 100,
    pageBgColorAlpha: 100,
    topBarColor: '#222222',
    topBarColorAlpha: 100,
    bottomBarColor: '#222222',
    bottomBarColorAlpha: 100,
    statBarTextColor: '#FFFFFF',
    statBarTextColorAlpha: 100,
    mentionBgColor: '#333333',
    mentionBgColorAlpha: 100,
    activeContactBgColor: '#3C8CB6',
    activeContactBgColorAlpha: 100,
    mentionLinkColor: '#58A8CF',
    mentionLinkColorAlpha: 100,
    resourceCardBgColor: '#333333',
    resourceCardBgColorAlpha: 100,
    exchangeResourceIconBgColor: '#333333',
    exchangeResourceIconBgColorAlpha: 100,
    hideBuildingOverlay: false,
    showXpButton: true,
    notifyBuildingsEnabled: false,
    notifyPhase: true,
    notifyEvents: true,
    nextBuildingDisplay: 'pill',
    marketFeePct: 3,
  };
  const SETTINGS_CHOICES = {
    language: ['fr', 'en'],
    nextBuildingDisplay: ['pill', 'title', 'both', 'off'],
  };

  // --- Stockage durable ---
  //
  // Tout ce que le joueur a configuré lui-même (réglages, fond d'écran,
  // niveaux des bâtiments, notes, calculatrice) vit dans le stockage de
  // Tampermonkey : il survit à un nettoyage des cookies ou à une déconnexion,
  // contrairement au localStorage du site. Le localStorage sert de repli et,
  // à la première lecture, de source pour reprendre les anciennes données.
  const HAS_GM_STORAGE = typeof GM_getValue === 'function' && typeof GM_setValue === 'function';

  function readLocal(key) {
    try {
      return localStorage.getItem(key);
    } catch (err) {
      return null; // stockage du site bloqué
    }
  }

  function writeLocal(key, raw) {
    try {
      localStorage.setItem(key, raw);
      return true;
    } catch (err) {
      return false; // quota plein ou stockage bloqué
    }
  }

  function readDurable(key) {
    if (HAS_GM_STORAGE) {
      try {
        const raw = GM_getValue(key, null);
        if (typeof raw === 'string') return raw === '' ? null : raw; // '' = valeur retirée volontairement
        const legacy = readLocal(key);
        if (legacy != null) GM_setValue(key, legacy); // reprise des données d'avant la v1.35
        return legacy;
      } catch (err) {
        // stockage Tampermonkey indisponible : on passe au repli
      }
    }
    return readLocal(key);
  }

  // mirror : garde aussi une copie dans le localStorage (inutile pour une
  // image de plusieurs Mo, qui prendrait la place dont le jeu a besoin).
  function writeDurable(key, raw, { mirror = true } = {}) {
    let ok = false;
    if (HAS_GM_STORAGE) {
      try {
        GM_setValue(key, raw);
        ok = true;
      } catch (err) {
        ok = false;
      }
    }
    if (mirror || !ok) return writeLocal(key, raw) || ok;
    removeLocal(key);
    return ok;
  }

  function removeLocal(key) {
    try {
      localStorage.removeItem(key);
    } catch (err) {
      // rien à faire de plus
    }
  }

  function removeDurable(key) {
    if (HAS_GM_STORAGE) {
      try {
        GM_setValue(key, '');
      } catch (err) {
        // rien à faire de plus
      }
    }
    removeLocal(key);
  }

  function parseJson(raw, fallback) {
    try {
      const value = raw == null ? null : JSON.parse(raw);
      return value == null ? fallback : value;
    } catch (err) {
      return fallback;
    }
  }

  // Ne garde que les réglages connus et bien formés. Indispensable depuis
  // qu'on peut importer un fichier : ces valeurs finissent dans du HTML et du
  // CSS, un fichier piégé pourrait sinon injecter du code dans la page du jeu.
  function sanitizeSettings(raw) {
    const clean = {};
    if (!raw || typeof raw !== 'object') return clean;
    Object.keys(DEFAULT_SETTINGS).forEach((key) => {
      const value = raw[key];
      const reference = DEFAULT_SETTINGS[key];
      if (SETTINGS_CHOICES[key]) {
        if (SETTINGS_CHOICES[key].includes(value)) clean[key] = value;
      } else if (key === 'marketFeePct') {
        if (typeof value === 'number' && value >= 0 && value <= 50) clean[key] = value; // seule valeur à décimales
      } else if (typeof reference === 'boolean') {
        if (typeof value === 'boolean') clean[key] = value;
      } else if (typeof reference === 'number') {
        const max = key === 'colorFilterHue' ? 360 : 100;
        if (typeof value === 'number' && Number.isFinite(value)) clean[key] = Math.min(max, Math.max(0, Math.round(value)));
      } else if (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)) {
        clean[key] = value;
      }
    });
    return clean;
  }

  // Les réglages sont gardés en mémoire : l'aperçu est immédiat, et deux
  // changements rapprochés ne peuvent plus s'écraser l'un l'autre.
  const SETTINGS_SAVE_DELAY_MS = 300;
  let settingsCache = null;
  let pendingSettings = {}; // modifications pas encore écrites
  let settingsSaveTimer = null;

  function loadSettings() {
    if (!settingsCache) {
      settingsCache = { ...DEFAULT_SETTINGS, ...sanitizeSettings(parseJson(readDurable(SETTINGS_KEY), {})) };
    }
    return settingsCache;
  }

  function flushSettings() {
    clearTimeout(settingsSaveTimer);
    settingsSaveTimer = null;
    if (Object.keys(pendingSettings).length === 0) return;
    pendingSettings = {};
    writeDurable(SETTINGS_KEY, JSON.stringify(settingsCache));
  }

  function saveSettings(patch) {
    settingsCache = { ...loadSettings(), ...patch };
    pendingSettings = { ...pendingSettings, ...patch };
    flushSettings();
    return settingsCache;
  }

  // Pour les curseurs : effet immédiat, écriture une fois le geste terminé.
  function saveSettingsSoon(patch) {
    settingsCache = { ...loadSettings(), ...patch };
    pendingSettings = { ...pendingSettings, ...patch };
    clearTimeout(settingsSaveTimer);
    settingsSaveTimer = setTimeout(flushSettings, SETTINGS_SAVE_DELAY_MS);
  }

  function applyAllCustomization() {
    applyColorFilter();
    applyChatColors();
    applyCustomBackground();
    applyMapOverlayVisibility();
    applyXpButtonVisibility();
    applyDynamicFavicon(lastKnownLevel);
  }

  // Réglage modifié dans un autre onglet du jeu : on l'adopte ici aussi,
  // sinon le prochain changement fait dans cet onglet l'effacerait.
  if (typeof GM_addValueChangeListener === 'function') {
    GM_addValueChangeListener(SETTINGS_KEY, (name, oldValue, newValue, remote) => {
      if (!remote) return;
      settingsCache = { ...DEFAULT_SETTINGS, ...sanitizeSettings(parseJson(newValue, {})), ...pendingSettings };
      applyAllCustomization();
      refreshMenuList();
      renderNextBuilding();
    });
  }

  // --- Traduction (FR/EN) ---
  //
  // currentLanguage est mis en cache au démarrage (et à chaque changement)
  // plutôt que relu depuis loadSettings() à chaque appel de t() — cette
  // fonction est appelée très souvent (construction de chaque panneau).

  let currentLanguage = 'fr';

  const I18N = {
    fr: {
      'menu.openAria': 'Ouvrir le menu FoxTool',
      'menu.margin': 'Marge de vente',
      'menu.home': 'Accueil',
      'menu.readyOne': '1 prêt',
      'menu.readyMany': '{count} prêts',
      'home.phase': 'Phase',
      'home.next': 'Prochain bâtiment',
      'home.openMap': 'Passe par la Carte',
      'home.prices': 'Prix suivis',
      'home.addFavorites': 'Ajouter des favoris (★)',
      'home.morePrices': 'Voir les {count} autres',
      'home.reminders': 'Rappels',
      'common.save': 'Enregistrer',
      'alerts.title': 'Alertes',
      'watch.favorite': 'Ajouter ou retirer des favoris',
      'watch.setAlert': 'Alerte de prix',
      'watch.below': 'Sous $',
      'watch.above': 'Au-dessus de $',
      'watch.alertBelow': '{name} est à {price} (seuil : sous {limit})',
      'watch.alertAbove': '{name} est à {price} (seuil : au-dessus de {limit})',
      'watch.alertEvent': 'Événement sur {name} : {modifier} % jusqu\'au {until}',
      'phase.changed': 'Phase économique : {from} → {to}',
      'phase.tooltip': 'Phase économique actuelle, selon SimcoTools',
      'next.readyOne': '{name} prêt',
      'next.readyMany': '{count} prêts',
      'next.ready': 'prêt',
      'next.tooltip': 'Prochain bâtiment libre. Clic : liste des bâtiments. Glisser : déplacer.',
      'notes.reminder': 'Rappel',
      'notes.reminderClear': 'Supprimer le rappel',
      'notes.reminderPast': 'Choisis une date à venir.',
      'calc.pick': 'Récupérer un prix sur la page',
      'calc.pickNone': 'Aucun nombre trouvé à cet endroit. Clique directement sur le prix.',
      'calc.sendTitle': 'Envoyer à la calculatrice',
      'options.notifyPhase': 'Prévenir quand la phase économique change',
      'options.notifyEvents': 'Prévenir des événements sur mes favoris',
      'options.notifyHint': 'Les favoris et les seuils de prix se règlent dans « Prix du marché ». Le jeu doit rester ouvert dans un onglet.',
      'options.next': 'Prochain bâtiment libre',
      'options.next.pill': 'Étiquette à l\'écran',
      'options.next.title': 'Titre de l\'onglet',
      'options.next.both': 'Les deux',
      'options.next.off': 'Masqué',
      'options.nextHint': 'Hors de la Carte, le compteur continue d\'après ta dernière visite. Repasse par la Carte après avoir relancé une production.',
      'theme.hint': 'Thèmes prêts à l\'emploi, ou code d\'un autre joueur\u00a0:',
      'theme.fox': 'Renard',
      'theme.ocean': 'Océan',
      'theme.forest': 'Forêt',
      'theme.amethyst': 'Améthyste',
      'theme.contrast': 'Contraste',
      'theme.undo': 'Revenir à mes couleurs',
      'theme.code': 'Code de thème',
      'theme.apply': 'Appliquer',
      'theme.copy': 'Mon code',
      'theme.applied': 'Thème appliqué.',
      'theme.invalid': 'Code incomplet ou incorrect. Recopie-le en entier.',
      'theme.copied': 'Ton code est copié : colle-le où tu veux.',
      'theme.copyManually': 'Copie le code sélectionné (Ctrl+C).',
      'margin.title': 'Marge de vente',
      'margin.exchange': 'Bourse',
      'margin.contract': 'Contrat',
      'margin.perUnit': 'Par unité',
      'margin.total': 'Total',
      'margin.choose': 'Choisir…',
      'margin.samePrice': 'même prix',
      'margin.fillIn': 'Renseigne au moins le coût et le prix de vente.',
      'margin.pageRead': 'Coût et quantité lus sur la fiche de l\'entrepôt.',
      'margin.pageHint': 'Ouvre ce panneau depuis la fiche d\'un produit de l\'entrepôt pour remplir le coût et la quantité automatiquement.',
      'margin.priceHint': 'Moyenne du marché Q{quality} : {vwap}. Prix le plus bas, toutes qualités : {lowest}.',
      'margin.breakEven': 'Pour ne rien perdre : {exchange} à la Bourse, {contract} en contrat.',
      'margin.field.resource': 'Ressource',
      'margin.field.quality': 'Qualité',
      'margin.field.cost': 'Coût par unité ($)',
      'margin.field.quantity': 'Quantité',
      'margin.field.price': 'Prix de vente ($)',
      'margin.field.contract': 'Prix en contrat ($)',
      'margin.field.fee': 'Frais de Bourse (%)',
      'margin.field.transport': 'Transport par unité',
      'margin.field.transport-price': 'Prix du transport ($)',
      'diag.warehouse': 'Fiche de l\'entrepôt',
      'diag.goWarehouse': 'à tester sur un produit',
      'diag.qualities': 'lue, {count} qualité(s)',
      'unit.day': 'j',
      'seasons.yearHint': "Dates affichées par l'encyclopédie du jeu en 2026. Elles changent d'une année à l'autre, surtout Ramadan et Pâques.",
      'diag.run': 'Vérifier la compatibilité',
      'diag.realm': 'Royaume',
      'diag.level': 'Badge de niveau',
      'diag.buildings': 'Bâtiments reconnus',
      'diag.timers': 'Minuteries lues',
      'diag.market': 'Offres de la Bourse',
      'diag.contracts': 'Contrats entrants',
      'diag.colors': 'Couleurs (repères présents)',
      'diag.storage': 'Stockage',
      'diag.notFound': 'introuvable',
      'diag.browserOnly': 'navigateur seulement',
      'diag.goMap': 'à tester sur la Carte',
      'diag.goMarket': 'à tester sur la Bourse',
      'diag.goContracts': 'à tester sur les contrats',
      'diag.legend': 'FoxTool v{version}. ⚠ = non reconnu sur cette page : envoie une capture à TAMED FOX. Pour les couleurs, il est normal de ne pas tout trouver sur une seule page.',
      'xp.openAria': 'Ouvrir le calculateur XP',
      'menu.moderators': 'Modérateurs',
      'menu.events': 'Événements',
      'menu.buildings': 'Bâtiments',
      'menu.notes': 'Bloc-notes',
      'menu.calculator': 'Calculatrice',
      'calc.title': 'Calculatrice',
      'calc.close': 'Fermer la calculatrice',
      'calc.clear': 'Tout effacer',
      'calc.backspace': 'Effacer le dernier chiffre',
      'calc.error': 'Erreur',
      'notes.title': 'Bloc-notes',
      'notes.placeholder': 'Écris tes notes ici…',
      'notes.hint': 'Enregistré automatiquement sur ton ordinateur (rien n\'est envoyé en ligne). Exporte de temps en temps un fichier de sauvegarde.',
      'notes.defaultName': 'Note {n}',
      'notes.export': 'Exporter (sauvegarde)',
      'notes.import': 'Importer',
      'notes.importConfirm': 'Remplacer tes notes actuelles par celles du fichier ?',
      'notes.add': 'Nouvel onglet',
      'notes.rename': 'Renommer',
      'notes.delete': 'Supprimer',
      'notes.renamePrompt': 'Nouveau nom de l\'onglet :',
      'notes.deleteConfirm': 'Supprimer l\'onglet « {name} » et son contenu ?',
      'menu.realmStats': 'Statistiques du royaume',
      'menu.seasons': 'Saisons',
      'menu.prices': 'Prix du marché',
      'menu.externalTools': 'Outils externes',
      'menu.customization': 'Personnalisation',
      'menu.options': 'Options',
      'common.close': 'Fermer',
      'common.refresh': 'Actualiser',
      'common.loading': 'Chargement…',
      'common.waitingGameData': 'Un instant, en attente des données du jeu…',
      'common.loadFailed': 'Échec du chargement. Réessaie dans un instant.',
      'toast.title': 'Bienvenue à bord',
      'toast.text':
        "Cette extension est développée par TAMED FOX, un joueur de la communauté Sim Companies, pour améliorer votre expérience de jeu. Retrouvez tous les outils depuis le bouton en haut à droite.",
      'xp.title': 'Calculateur XP',
      'xp.levelPlaceholder': 'Niveau —',
      'xp.progressPlaceholder': '—',
      'xp.ratePlaceholder': 'Vitesse : —',
      'xp.etaPlaceholder': '—',
      'xp.level': 'Niveau {level} — {levelName}',
      'xp.progress': '{experience} / {experienceToNextLevel} XP ({pct} %)',
      'xp.rateInstant': 'Vitesse : <span>{rate} XP/h</span> ({parts})',
      'xp.rateMeasured': 'Vitesse : <span>{rate} XP/h</span> (mesurée)',
      'xp.staleNote': 'dernière vue sur la carte il y a {minutes} min',
      'xp.etaLine': 'Niveau suivant dans <span>{duration}</span>',
      'xp.unavailable': 'Vitesse : indisponible sur cette page',
      'xp.unavailableHint': "Va sur l'onglet Carte pour une estimation instantanée de tes bâtiments actifs.",
      'xp.active': 'actif',
      'xp.actives': 'actifs',
      'xp.construction': 'en construction',
      'xp.recreational': 'récréatif',
      'xp.recreationals': 'récréatifs',
      'xp.recreationalLevelsLabel': 'Niveau des bâtiments récréatifs :',
      'xp.recreationalFallback': 'Bâtiment récréatif #{index}',
      'events.title': 'Événements',
      'events.openToLoad': 'Ouvre ce panneau pour charger les événements en cours.',
      'events.none': 'Aucun événement en cours sur ce realm actuellement.',
      'events.colResource': 'Ressource',
      'events.colModifier': 'Modif.',
      'events.colUntil': "Jusqu'au",
      'events.colSince': 'Depuis',
      'events.resourceFallback': 'Ressource #{kind}',
      'prices.title': 'Prix du marché',
      'prices.hint': 'Prix le plus bas actuellement affiché, toutes qualités confondues.',
      'prices.searchPlaceholder': 'Rechercher une ressource...',
      'prices.sortNameAsc': 'Nom A→Z',
      'prices.sortNameDesc': 'Nom Z→A',
      'prices.sortPriceDesc': 'Prix décroissant',
      'prices.sortPriceAsc': 'Prix croissant',
      'prices.openToLoad': 'Ouvre ce panneau pour charger les prix.',
      'prices.noMatch': 'Aucune ressource ne correspond à la recherche.',
      'prices.colResource': 'Ressource',
      'prices.colPrice': 'Prix',
      'prices.resourceFallback': 'Ressource #{kind}',
      'realmStats.title': 'Statistiques du royaume',
      'realmStats.total': '{count} bâtiments au total',
      'realmStats.searchPlaceholder': 'Rechercher un bâtiment...',
      'realmStats.sortCountDesc': 'Les plus construits',
      'realmStats.sortCountAsc': 'Les moins construits',
      'realmStats.sortNameAsc': 'Nom A→Z',
      'realmStats.sortNameDesc': 'Nom Z→A',
      'realmStats.openToLoad': 'Ouvre ce panneau pour charger les statistiques.',
      'realmStats.noMatch': 'Aucun bâtiment ne correspond à la recherche.',
      'realmStats.phaseBoom': 'Boom',
      'realmStats.phaseNormal': 'Normale',
      'realmStats.phaseRecession': 'Récession',
      'seasons.title': 'Saisons',
      'seasons.production': 'Production',
      'seasons.retail': 'Vente',
      'seasons.autumnHarvest': "Récolte d'automne",
      'seasons.ramadan': 'Ramadan',
      'seasons.ramadanDates': '18 février – 19 mars',
      'seasons.easter': 'Pâques',
      'seasons.easterDates': '2 avril – 12 avril',
      'seasons.summer': 'Été',
      'seasons.summerDates': '8 juillet – 29 août',
      'seasons.halloween': 'Halloween',
      'seasons.halloweenDates': '10 octobre – 5 novembre',
      'seasons.xmas': 'Noël',
      'seasons.xmasDates': '1 décembre – 27 décembre',
      'moderators.title': 'Modérateurs FR',
      'moderators.viewProfile': 'Voir le profil en jeu',
      'externalTools.title': 'Outils externes',
      'options.title': 'Options',
      'options.restaurants': 'Je possède des restaurants',
      'options.restaurantsHint':
        'Active certains détails spécifiques aux restaurants (ex. le tag "Ingrédient restaurant" dans les Événements). Désactivé, ces détails restent masqués — utile si tu joues un autre type de business.',
      'options.notifyBuildings': 'Notifications bâtiments',
      'options.notifyBuildingsHint':
        "Affiche une notification du navigateur quand une construction/amélioration ou une production se termine. Nécessite d'autoriser les notifications pour ce site, et de garder cet onglet ouvert.",
      'options.language': 'Langue de l\'outil',
      'options.languageHint': "Change la langue de l'interface de FoxTool (pas celle du jeu lui-même).",
      'alert.notifPermissionDenied':
        'Les notifications sont bloquées pour ce site dans ton navigateur. Autorise-les dans les réglages du site pour activer cette option.',
      'notif.constructionDone': '{name} a terminé sa construction/amélioration !',
      'notif.productionReady': '{name} a terminé sa production !',
      'changelog.title': 'Nouveautés',
      'changelog.current': 'version actuelle',
      'menu.changelog': 'Nouveautés',
      'buildings.title': 'Bâtiments',
      'buildings.openToLoad': 'Ouvre ce panneau depuis la page Carte pour voir tes bâtiments.',
      'buildings.none': 'Aucun bâtiment détecté. Ouvre ce panneau depuis la page Carte.',
      'buildings.noMatch': 'Aucun bâtiment ne correspond à cette recherche.',
      'buildings.searchPlaceholder': 'Rechercher un bâtiment…',
      'buildings.sortRemainingAsc': 'Temps restant (croissant)',
      'buildings.sortRemainingDesc': 'Temps restant (décroissant)',
      'buildings.sortNameAsc': 'Nom (A → Z)',
      'buildings.sortNameDesc': 'Nom (Z → A)',
      'buildings.statusActive': 'Actif',
      'buildings.statusConstruction': 'Construction',
      'buildings.statusRecreational': 'Récréatif',
      'buildings.remaining': '{duration} restant',
      'buildings.noTimer': 'Pas de minuteur',
      'xp.historyTitle': 'Historique (12h)',
      'xp.historyEmpty': 'Pas encore assez de données — reviens dans quelques minutes.',
      'customization.title': 'Personnalisation',
      'customization.export': 'Exporter ma sauvegarde',
      'customization.import': 'Importer une sauvegarde',
      'customization.exportNotes': 'Inclure mes notes',
      'customization.backupHint':
        "Un seul fichier avec tes réglages, ton fond d'écran, les niveaux de tes bâtiments et tes notes. Décoche « Inclure mes notes » si tu veux partager tes couleurs avec un autre joueur.",
      'duplicate.title': 'FoxTool est installé deux fois',
      'duplicate.text':
        "Une autre copie (sans doute l'ancien « Karmine Tool ») tourne déjà. Ouvre Tampermonkey → Tableau de bord, supprime l'ancienne, puis recharge la page.",
      'customization.colorFilter': 'Filtre de couleur sur le jeu',
      'customization.colorFilterHint':
        "Teinte globale appliquée sur le jeu (pas sur cet outil). Le jeu n'ayant pas de palette centralisée, c'est un filtre uniforme plutôt qu'un reskin précis — un effet \"filtre\" plus qu'un vrai thème sur-mesure.",
      'customization.favicon': 'Favicon dynamique (niveau)',
      'customization.faviconHint': "Affiche ton niveau actuel directement dans l'icône de l'onglet. Purement cosmétique.",
      'customization.showXpButton': 'Afficher le bouton XP',
      'customization.showXpButtonHint':
        "Le bouton « XP » placé sous ton niveau. Si tu le masques, le calculateur reste accessible depuis le menu FoxTool.",
      'customization.hideBuildingOverlay': 'Masquer le bandeau sur les bâtiments (carte)',
      'customization.hideBuildingOverlayHint':
        "Cache le temps de production restant, la note et le taux d'occupation affichés sur chaque bâtiment de la carte.",
      'customization.chatColors': 'Personnaliser les couleurs du chat',
      'customization.resetColors': 'Réinitialiser les couleurs',
      'customization.chatColorsHint':
        "S'applique uniquement sur la page Chat. Repose sur une classe interne du jeu qui peut changer à une future mise à jour — sans gravité si ça arrive, la personnalisation cesse juste de s'appliquer.",
      'customization.customBg': "Fond d'écran personnalisé (carte)",
      'customization.removeImage': "Retirer l'image",
      'customization.customBgHint':
        "Remplace le fond de la carte par une image de ton choix (max environ 3 Mo). S'appuie sur #page, un identifiant du jeu plutôt qu'une classe générée — plus stable.",
      'chatColor.ownBg': 'Fond — tes messages',
      'chatColor.ownText': 'Texte — tes messages',
      'chatColor.otherBg': 'Fond — messages des autres',
      'chatColor.otherText': 'Texte — messages des autres',
      'chatColor.convBg': 'Fond de la conversation',
      'chatColor.senderName': "Pseudo de l'expéditeur (salons publics)",
      'chatColor.timestamp': 'Horodatage',
      'chatColor.sectionHeader': 'En-têtes de section (Salons/Contacts)',
      'chatColor.inputBg': 'Fond — zone de saisie',
      'chatColor.inputText': 'Texte — zone de saisie',
      'chatColor.tickerScrollbar': 'Barre de défilement — bandeau de ressources',
      'chatColor.resourceCardBg': 'Fond des cartes de ressources',
      'chatColor.exchangeResourceIconBg': 'Fond des icônes de ressource (Bourse)',
      'chatColor.pageBg': 'Fond de la page (tout le jeu)',
      'chatColor.topBar': 'Barre du haut',
      'chatColor.bottomBar': 'Barre du bas (Carte/Entrepôt/...)',
      'chatColor.statBarText': 'Texte des barres (argent/XP/simboost)',
      'chatColor.mentionBg': 'Fond — message où tu es cité',
      'chatColor.activeContactBg': 'Fond — salon/contact ouvert',
      'chatColor.mentionLink': 'Liens/mentions (tes messages et ceux des autres)',
      'chatColor.scrollbar': 'Barre de défilement (tout le jeu)',
      'alert.imageTooLarge': 'Image trop lourde (max environ 3 Mo). Choisis une image plus légère.',
      'alert.imageSaveFailed':
        "Échec de l'enregistrement : l'image est trop volumineuse pour le stockage disponible. Essaie une image plus légère.",
      'alert.imageReadFailed': "Échec de la lecture de l'image. Réessaie avec un autre fichier.",
      'alert.importInvalidFile': "Fichier invalide : ce n'est pas un export valide de FoxTool.",
      'alert.importNothingFound': 'Aucun réglage reconnu dans ce fichier.',
      'alert.importReadFailed': 'Échec de la lecture du fichier.',
      'vwap.tooltipContract': 'VWAP (7 jours, qualité {quality}) : ${vwap} — voir sur SimcoTools',
      'vwap.tooltipMarket': 'VWAP (7 jours, qualité {quality}) : ${vwap}',
      'common.opacity': 'Opacité',
    },
    en: {
      'menu.openAria': 'Open the FoxTool menu',
      'menu.margin': 'Sales margin',
      'menu.home': 'Home',
      'menu.readyOne': '1 ready',
      'menu.readyMany': '{count} ready',
      'home.phase': 'Phase',
      'home.next': 'Next building',
      'home.openMap': 'Visit the Map',
      'home.prices': 'Watched prices',
      'home.addFavorites': 'Add favorites (★)',
      'home.morePrices': 'See {count} more',
      'home.reminders': 'Reminders',
      'common.save': 'Save',
      'alerts.title': 'Alerts',
      'watch.favorite': 'Add to or remove from favorites',
      'watch.setAlert': 'Price alert',
      'watch.below': 'Below $',
      'watch.above': 'Above $',
      'watch.alertBelow': '{name} is at {price} (limit: below {limit})',
      'watch.alertAbove': '{name} is at {price} (limit: above {limit})',
      'watch.alertEvent': 'Event on {name}: {modifier}% until {until}',
      'phase.changed': 'Economic phase: {from} → {to}',
      'phase.tooltip': 'Current economic phase, from SimcoTools',
      'next.readyOne': '{name} ready',
      'next.readyMany': '{count} ready',
      'next.ready': 'ready',
      'next.tooltip': 'Next free building. Click: building list. Drag: move.',
      'notes.reminder': 'Reminder',
      'notes.reminderClear': 'Remove the reminder',
      'notes.reminderPast': 'Pick a future date.',
      'calc.pick': 'Pick a price from the page',
      'calc.pickNone': 'No number found there. Click directly on the price.',
      'calc.sendTitle': 'Send to the calculator',
      'options.notifyPhase': 'Tell me when the economic phase changes',
      'options.notifyEvents': 'Tell me about events on my favorites',
      'options.notifyHint': 'Favorites and price limits are set in "Market prices". The game must stay open in a tab.',
      'options.next': 'Next free building',
      'options.next.pill': 'On-screen label',
      'options.next.title': 'Tab title',
      'options.next.both': 'Both',
      'options.next.off': 'Hidden',
      'options.nextHint': 'Away from the Map, the countdown relies on your last visit. Go back to the Map after restarting a production.',
      'theme.hint': 'Ready-made themes, or another player\'s code:',
      'theme.fox': 'Fox',
      'theme.ocean': 'Ocean',
      'theme.forest': 'Forest',
      'theme.amethyst': 'Amethyst',
      'theme.contrast': 'Contrast',
      'theme.undo': 'Back to my colors',
      'theme.code': 'Theme code',
      'theme.apply': 'Apply',
      'theme.copy': 'My code',
      'theme.applied': 'Theme applied.',
      'theme.invalid': 'Incomplete or incorrect code. Copy it in full.',
      'theme.copied': 'Your code is copied: paste it anywhere.',
      'theme.copyManually': 'Copy the selected code (Ctrl+C).',
      'margin.title': 'Sales margin',
      'margin.exchange': 'Exchange',
      'margin.contract': 'Contract',
      'margin.perUnit': 'Per unit',
      'margin.total': 'Total',
      'margin.choose': 'Choose…',
      'margin.samePrice': 'same price',
      'margin.fillIn': 'Enter at least the cost and the selling price.',
      'margin.pageRead': 'Cost and quantity read from the warehouse page.',
      'margin.pageHint': 'Open this panel from a product page in the warehouse to fill in the cost and quantity automatically.',
      'margin.priceHint': 'Market average Q{quality}: {vwap}. Lowest price, any quality: {lowest}.',
      'margin.breakEven': 'To break even: {exchange} on the Exchange, {contract} by contract.',
      'margin.field.resource': 'Resource',
      'margin.field.quality': 'Quality',
      'margin.field.cost': 'Cost per unit ($)',
      'margin.field.quantity': 'Quantity',
      'margin.field.price': 'Selling price ($)',
      'margin.field.contract': 'Contract price ($)',
      'margin.field.fee': 'Exchange fee (%)',
      'margin.field.transport': 'Transport per unit',
      'margin.field.transport-price': 'Transport price ($)',
      'diag.warehouse': 'Warehouse product page',
      'diag.goWarehouse': 'test on a product',
      'diag.qualities': 'read, {count} quality level(s)',
      'unit.day': 'd',
      'seasons.yearHint': 'Dates shown by the in-game encyclopedia in 2026. They change from year to year, especially Ramadan and Easter.',
      'diag.run': 'Check compatibility',
      'diag.realm': 'Realm',
      'diag.level': 'Level badge',
      'diag.buildings': 'Buildings recognized',
      'diag.timers': 'Timers read',
      'diag.market': 'Exchange offers',
      'diag.contracts': 'Incoming contracts',
      'diag.colors': 'Colors (markers present)',
      'diag.storage': 'Storage',
      'diag.notFound': 'not found',
      'diag.browserOnly': 'browser only',
      'diag.goMap': 'test on the Map',
      'diag.goMarket': 'test on the Exchange',
      'diag.goContracts': 'test on contracts',
      'diag.legend': 'FoxTool v{version}. ⚠ = not recognized on this page: send a screenshot to TAMED FOX. For colors, not finding everything on a single page is normal.',
      'xp.openAria': 'Open the XP calculator',
      'menu.moderators': 'Moderators',
      'menu.events': 'Events',
      'menu.buildings': 'Buildings',
      'menu.notes': 'Notepad',
      'menu.calculator': 'Calculator',
      'calc.title': 'Calculator',
      'calc.close': 'Close calculator',
      'calc.clear': 'Clear all',
      'calc.backspace': 'Delete last digit',
      'calc.error': 'Error',
      'notes.title': 'Notepad',
      'notes.placeholder': 'Write your notes here…',
      'notes.hint': 'Saved automatically on your computer (nothing is sent online). Export a backup file from time to time.',
      'notes.defaultName': 'Note {n}',
      'notes.export': 'Export (backup)',
      'notes.import': 'Import',
      'notes.importConfirm': 'Replace your current notes with the ones from the file?',
      'notes.add': 'New tab',
      'notes.rename': 'Rename',
      'notes.delete': 'Delete',
      'notes.renamePrompt': 'New tab name:',
      'notes.deleteConfirm': 'Delete the "{name}" tab and its content?',
      'menu.realmStats': 'Realm statistics',
      'menu.seasons': 'Seasons',
      'menu.prices': 'Market prices',
      'menu.externalTools': 'External tools',
      'menu.customization': 'Customization',
      'menu.options': 'Options',
      'common.close': 'Close',
      'common.refresh': 'Refresh',
      'common.loading': 'Loading…',
      'common.waitingGameData': 'One moment, waiting for game data…',
      'common.loadFailed': 'Failed to load. Try again in a moment.',
      'toast.title': 'Welcome aboard',
      'toast.text':
        'This extension is developed by TAMED FOX, a Sim Companies community player, to improve your gaming experience. Find all the tools from the button in the top right corner.',
      'xp.title': 'XP Calculator',
      'xp.levelPlaceholder': 'Level —',
      'xp.progressPlaceholder': '—',
      'xp.ratePlaceholder': 'Speed: —',
      'xp.etaPlaceholder': '—',
      'xp.level': 'Level {level} — {levelName}',
      'xp.progress': '{experience} / {experienceToNextLevel} XP ({pct}%)',
      'xp.rateInstant': 'Speed: <span>{rate} XP/h</span> ({parts})',
      'xp.rateMeasured': 'Speed: <span>{rate} XP/h</span> (measured)',
      'xp.staleNote': 'last seen on the map {minutes} min ago',
      'xp.etaLine': 'Next level in <span>{duration}</span>',
      'xp.unavailable': 'Speed: unavailable on this page',
      'xp.unavailableHint': 'Go to the Map tab for an instant estimate of your active buildings.',
      'xp.active': 'active',
      'xp.actives': 'active',
      'xp.construction': 'under construction',
      'xp.recreational': 'recreational',
      'xp.recreationals': 'recreational',
      'xp.recreationalLevelsLabel': 'Recreational building levels:',
      'xp.recreationalFallback': 'Recreational building #{index}',
      'events.title': 'Events',
      'events.openToLoad': 'Open this panel to load the current events.',
      'events.none': 'No events currently active on this realm.',
      'events.colResource': 'Resource',
      'events.colModifier': 'Mod.',
      'events.colUntil': 'Until',
      'events.colSince': 'Since',
      'events.resourceFallback': 'Resource #{kind}',
      'prices.title': 'Market Prices',
      'prices.hint': 'Currently displayed lowest price, all qualities combined.',
      'prices.searchPlaceholder': 'Search a resource...',
      'prices.sortNameAsc': 'Name A→Z',
      'prices.sortNameDesc': 'Name Z→A',
      'prices.sortPriceDesc': 'Price descending',
      'prices.sortPriceAsc': 'Price ascending',
      'prices.openToLoad': 'Open this panel to load prices.',
      'prices.noMatch': 'No resource matches your search.',
      'prices.colResource': 'Resource',
      'prices.colPrice': 'Price',
      'prices.resourceFallback': 'Resource #{kind}',
      'realmStats.title': 'Realm Statistics',
      'realmStats.total': '{count} buildings total',
      'realmStats.searchPlaceholder': 'Search a building...',
      'realmStats.sortCountDesc': 'Most built',
      'realmStats.sortCountAsc': 'Least built',
      'realmStats.sortNameAsc': 'Name A→Z',
      'realmStats.sortNameDesc': 'Name Z→A',
      'realmStats.openToLoad': 'Open this panel to load statistics.',
      'realmStats.noMatch': 'No building matches your search.',
      'realmStats.phaseBoom': 'Boom',
      'realmStats.phaseNormal': 'Normal',
      'realmStats.phaseRecession': 'Recession',
      'seasons.title': 'Seasons',
      'seasons.production': 'Production',
      'seasons.retail': 'Retail',
      'seasons.autumnHarvest': 'Autumn Harvest',
      'seasons.ramadan': 'Ramadan',
      'seasons.ramadanDates': 'February 18 – March 19',
      'seasons.easter': 'Easter',
      'seasons.easterDates': 'April 2 – April 12',
      'seasons.summer': 'Summer',
      'seasons.summerDates': 'July 8 – August 29',
      'seasons.halloween': 'Halloween',
      'seasons.halloweenDates': 'October 10 – November 5',
      'seasons.xmas': 'Christmas',
      'seasons.xmasDates': 'December 1 – December 27',
      'moderators.title': 'FR Moderators',
      'moderators.viewProfile': 'View in-game profile',
      'externalTools.title': 'External Tools',
      'options.title': 'Options',
      'options.restaurants': 'I own restaurants',
      'options.restaurantsHint':
        'Enables restaurant-specific details (e.g. the "Restaurant ingredient" tag in Events). When disabled, these details stay hidden — useful if you play another type of business.',
      'options.notifyBuildings': 'Building notifications',
      'options.notifyBuildingsHint':
        'Shows a browser notification when a construction/upgrade or a production run finishes. Requires allowing notifications for this site, and keeping this tab open.',
      'options.language': 'Tool language',
      'options.languageHint': "Changes the FoxTool interface language (not the game's own language).",
      'alert.notifPermissionDenied':
        'Notifications are blocked for this site in your browser. Allow them in the site settings to enable this option.',
      'notif.constructionDone': '{name} finished its construction/upgrade!',
      'notif.productionReady': '{name} finished its production!',
      'changelog.title': "What's new",
      'changelog.current': 'current version',
      'menu.changelog': "What's new",
      'buildings.title': 'Buildings',
      'buildings.openToLoad': 'Open this panel from the Map page to see your buildings.',
      'buildings.none': 'No building detected. Open this panel from the Map page.',
      'buildings.noMatch': 'No building matches this search.',
      'buildings.searchPlaceholder': 'Search a building…',
      'buildings.sortRemainingAsc': 'Time left (ascending)',
      'buildings.sortRemainingDesc': 'Time left (descending)',
      'buildings.sortNameAsc': 'Name (A → Z)',
      'buildings.sortNameDesc': 'Name (Z → A)',
      'buildings.statusActive': 'Active',
      'buildings.statusConstruction': 'Construction',
      'buildings.statusRecreational': 'Recreational',
      'buildings.remaining': '{duration} left',
      'buildings.noTimer': 'No timer',
      'xp.historyTitle': 'History (12h)',
      'xp.historyEmpty': 'Not enough data yet — check back in a few minutes.',
      'customization.title': 'Customization',
      'customization.export': 'Export my backup',
      'customization.import': 'Import a backup',
      'customization.exportNotes': 'Include my notes',
      'customization.backupHint':
        'A single file with your settings, background image, building levels and notes. Untick "Include my notes" if you want to share your colors with another player.',
      'duplicate.title': 'FoxTool is installed twice',
      'duplicate.text':
        'Another copy (probably the old "Karmine Tool") is already running. Open Tampermonkey → Dashboard, delete the old one, then reload the page.',
      'customization.colorFilter': 'Color filter on the game',
      'customization.colorFilterHint':
        "Global hue applied to the game (not to this tool). Since the game has no centralized color palette, this is a uniform filter rather than a precise reskin — more of a \"filter\" effect than a true custom theme.",
      'customization.favicon': 'Dynamic favicon (level)',
      'customization.faviconHint': 'Displays your current level directly in the tab icon. Purely cosmetic.',
      'customization.showXpButton': 'Show the XP button',
      'customization.showXpButtonHint':
        'The "XP" button under your level. If you hide it, the calculator remains available from the FoxTool menu.',
      'customization.hideBuildingOverlay': 'Hide building overlay (map)',
      'customization.hideBuildingOverlayHint':
        'Hides the remaining production time, rating, and occupancy rate shown on each building on the map.',
      'customization.chatColors': 'Customize chat colors',
      'customization.resetColors': 'Reset colors',
      'customization.chatColorsHint':
        "Only applies to the Chat page. Relies on an internal game class that may change in a future update — no big deal if that happens, the customization simply stops applying.",
      'customization.customBg': 'Custom background (map)',
      'customization.removeImage': 'Remove image',
      'customization.customBgHint':
        "Replaces the map background with an image of your choice (max ~3 MB). Relies on #page, a game identifier rather than a generated class — more stable.",
      'chatColor.ownBg': 'Background — your messages',
      'chatColor.ownText': 'Text — your messages',
      'chatColor.otherBg': "Background — others' messages",
      'chatColor.otherText': "Text — others' messages",
      'chatColor.convBg': 'Conversation background',
      'chatColor.senderName': 'Sender name (public rooms)',
      'chatColor.timestamp': 'Timestamp',
      'chatColor.sectionHeader': 'Section headers (Rooms/Contacts)',
      'chatColor.inputBg': 'Background — input box',
      'chatColor.inputText': 'Text — input box',
      'chatColor.tickerScrollbar': 'Scrollbar — resource ticker',
      'chatColor.resourceCardBg': 'Resource card background',
      'chatColor.exchangeResourceIconBg': 'Resource icon background (Exchange)',
      'chatColor.pageBg': 'Page background (whole game)',
      'chatColor.topBar': 'Top bar',
      'chatColor.bottomBar': 'Bottom bar (Map/Warehouse/...)',
      'chatColor.statBarText': 'Stat bars text (money/XP/simboost)',
      'chatColor.mentionBg': 'Background — message mentioning you',
      'chatColor.activeContactBg': 'Background — open room/contact',
      'chatColor.mentionLink': 'Links/mentions (your messages and others\')',
      'chatColor.scrollbar': 'Scrollbar (whole game)',
      'alert.imageTooLarge': 'Image too large (max ~3 MB). Choose a lighter image.',
      'alert.imageSaveFailed': 'Save failed: the image is too large for the available storage. Try a lighter image.',
      'alert.imageReadFailed': 'Failed to read the image. Try another file.',
      'alert.importInvalidFile': 'Invalid file: this is not a valid FoxTool export.',
      'alert.importNothingFound': 'No recognizable settings found in this file.',
      'alert.importReadFailed': 'Failed to read the file.',
      'vwap.tooltipContract': 'VWAP (7-day, quality {quality}): ${vwap} — view on SimcoTools',
      'vwap.tooltipMarket': 'VWAP (7-day, quality {quality}): ${vwap}',
      'common.opacity': 'Opacity',
    },
  };

  function t(key, vars) {
    const dict = I18N[currentLanguage] || I18N.fr;
    let str = dict[key] != null ? dict[key] : I18N.fr[key] != null ? I18N.fr[key] : key;
    if (vars) {
      Object.keys(vars).forEach((k) => {
        str = str.split(`{${k}}`).join(vars[k]);
      });
    }
    return str;
  }

  function localeTag() {
    return currentLanguage === 'en' ? 'en-US' : 'fr-FR';
  }

  // Les deux sites suivent la même règle : /fr/… en français, sans préfixe en anglais.
  function localizedUrl(origin, path) {
    return `${origin}/${currentLanguage === 'fr' ? 'fr/' : ''}${path}`;
  }

  function simcotoolsMarketUrl(realmId, resourceId) {
    return localizedUrl('https://simcotools.com', `market/${realmId}/${resourceId}`);
  }

  // --- Filtre de couleur ---
  //
  // Le jeu n'utilise pas de variables CSS centralisées pour ses couleurs
  // (vérifié : aucune trouvée hors Font Awesome), donc reteindre chaque
  // élément un par un serait fragile (classes générées, changent à chaque
  // mise à jour). On applique à la place un filtre CSS global sur le
  // conteneur du jeu (#root) uniquement — jamais sur nos propres panneaux,
  // qui sont ajoutés en dehors de #root.

  function applyColorFilter() {
    const settings = loadSettings();
    let styleEl = document.getElementById('kc-color-filter-style');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'kc-color-filter-style';
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = settings.colorFilterEnabled
      ? `#root { filter: hue-rotate(${settings.colorFilterHue}deg); }`
      : '';
  }

  // --- Favicon dynamique (niveau) ---
  //
  // Purement cosmétique : affiche ton niveau actuel directement dans
  // l'icône de l'onglet, dessiné à la volée sur un <canvas>. On mémorise
  // le favicon d'origine pour le restaurer proprement si désactivé.
  //
  // Chrome ne rafraîchit pas toujours l'onglet si on se contente de
  // changer le href d'un <link> existant : il faut le supprimer et en
  // recréer un neuf à chaque application pour forcer la mise à jour.

  let originalFaviconHref = null;
  let lastKnownLevel = null;
  let lastAppliedFaviconKey = null; // combine niveau + état d'activation : évite de redessiner le canvas si rien n'a changé depuis le dernier passage (appelé toutes les 5 min)

  function setFaviconHref(href) {
    document.querySelectorAll('link[rel~="icon"]').forEach((el) => el.remove());
    const link = document.createElement('link');
    link.rel = 'icon';
    link.href = href;
    document.head.appendChild(link);
  }

  function applyDynamicFavicon(level) {
    const settings = loadSettings();
    if (originalFaviconHref == null) {
      const existing = document.querySelector('link[rel~="icon"]');
      originalFaviconHref = (existing && existing.href) || '/favicon.ico';
    }

    const key = `${settings.faviconEnabled}:${level}`;
    if (key === lastAppliedFaviconKey) return; // ni le niveau ni l'activation n'ont changé, rien à refaire
    lastAppliedFaviconKey = key;

    if (!settings.faviconEnabled || level == null) {
      setFaviconHref(originalFaviconHref);
      return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 32;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#E8A33D';
    ctx.fillRect(0, 0, 32, 32);
    ctx.fillStyle = '#10151F';
    ctx.font = 'bold 15px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(level), 16, 17);
    setFaviconHref(canvas.toDataURL('image/png'));
  }

  // --- Personnalisation des couleurs du chat ---
  //
  // Repéré par inspection manuelle (pas de sélecteur stable type aria-label
  // disponible ici, contrairement au reste du jeu) :
  // - .css-4hxmqy  = bulle de TES messages envoyés (fond + texte)
  // - .css-1h4m491 = bulle des messages des AUTRES joueurs
  // - .css-15aq8s1 = fond de la conversation + pseudo dans le titre
  // - .css-50zrmy  = pseudo de l'expéditeur (au-dessus de chaque message,
  //   dans les salons publics)
  // - .css-12lfnwr = horodatage ("il y a X minutes")
  // - .well-header = en-têtes de section ("SALONS DE CHAT", "CONTACTS") —
  //   celle-ci n'est PAS générée aléatoirement (nom de classe stable,
  //   reliquat Bootstrap), donc plus fiable que les autres.
  // Les classes .css-XXXXX sont générées par le framework du jeu : elles
  // peuvent changer à sa prochaine mise à jour. Sans gravité si ça arrive —
  // la personnalisation cesse juste de s'appliquer, rien ne casse pour
  // autant (contrairement à une refonte de mise en page).

  function hexToRgba(hex, alphaPercent) {
    const clean = (hex || '#000000').replace('#', '');
    const r = parseInt(clean.substring(0, 2), 16) || 0;
    const g = parseInt(clean.substring(2, 4), 16) || 0;
    const b = parseInt(clean.substring(4, 6), 16) || 0;
    const a = Math.max(0, Math.min(100, alphaPercent == null ? 100 : alphaPercent)) / 100;
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }

  function applyChatColors() {
    const settings = loadSettings();
    let styleEl = document.getElementById('kc-chat-colors-style');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'kc-chat-colors-style';
      document.head.appendChild(styleEl);
    }
    // Chaque couleur est convertie en rgba() avec son opacité propre
    // (0-100, stockée dans un réglage "<clé>Alpha" séparé — les <input
    // type="color"> natifs ne gèrent pas la transparence).
    const c = {};
    CHAT_COLOR_FIELDS.forEach((f) => {
      c[f.settingKey] = hexToRgba(settings[f.settingKey], settings[`${f.settingKey}Alpha`]);
    });
    styleEl.textContent = settings.chatColorsEnabled
      ? `
        .css-4hxmqy { background: ${c.chatOwnBubbleColor} !important; color: ${c.chatOwnTextColor} !important; }
        .css-1h4m491 { background: ${c.chatOtherBubbleColor} !important; color: ${c.chatOtherBubbleTextColor} !important; }
        .css-15aq8s1 { background: ${c.chatConversationBgColor} !important; }
        .css-50zrmy { color: ${c.chatSenderNameColor} !important; }
        .css-12lfnwr { color: ${c.chatTimestampColor} !important; }
        .well-header { color: ${c.chatSectionHeaderColor} !important; }
        textarea[placeholder*="crire ici"] { background: ${c.chatInputBgColor} !important; color: ${c.chatInputTextColor} !important; }
        .css-1k853ki { background: ${c.resourceTickerScrollbarColor} !important; }
        .css-q07d9g { background: ${c.resourceCardBgColor} !important; }
        .css-1p8iboq { background: ${c.exchangeResourceIconBgColor} !important; }
        body { background: ${c.pageBgColor} !important; }
        .navbar-fixed-top { background: ${c.topBarColor} !important; }
        .css-15rmbqw { background: ${c.bottomBarColor} !important; }
        .css-1tkqeqv { color: ${c.statBarTextColor} !important; }
        .css-2iawg9 { background: ${c.mentionBgColor} !important; }
        .css-l1ucdn { background: ${c.activeContactBgColor} !important; }
        .css-1h4m491 a { color: ${c.mentionLinkColor} !important; }
        .css-4hxmqy a { color: ${c.mentionLinkColor} !important; }
        #root ::-webkit-scrollbar { width: 10px; height: 10px; }
        #root ::-webkit-scrollbar-track { background: transparent; }
        #root ::-webkit-scrollbar-thumb { background: ${c.chatScrollbarColor} !important; border-radius: 6px; }
      `
      : '';
  }

  // --- Fond d'écran personnalisé (carte) ---
  //
  // Stocké séparément des autres réglages (pas dans SETTINGS_KEY) car une
  // image encodée peut être volumineuse — on ne veut pas risquer de faire
  // échouer la sauvegarde des couleurs du chat si le quota est dépassé.
  // #page est un vrai identifiant du jeu (pas une classe générée), donc
  // plus stable que le reste de nos sélecteurs.

  const CUSTOM_BG_KEY = 'kc_custom_background_v1';
  const CUSTOM_BG_MAX_FILE_SIZE = 3 * 1024 * 1024; // 3 Mo

  const CUSTOM_BG_REGEX = /^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=]+$/i;

  function isValidBackground(dataUrl) {
    return typeof dataUrl === 'string' && CUSTOM_BG_REGEX.test(dataUrl);
  }

  function loadCustomBackground() {
    const dataUrl = readDurable(CUSTOM_BG_KEY);
    return isValidBackground(dataUrl) ? dataUrl : null;
  }

  function saveCustomBackground(dataUrl) {
    return writeDurable(CUSTOM_BG_KEY, dataUrl, { mirror: false });
  }

  function removeCustomBackground() {
    removeDurable(CUSTOM_BG_KEY);
  }

  function applyCustomBackground() {
    let styleEl = document.getElementById('kc-custom-bg-style');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'kc-custom-bg-style';
      document.head.appendChild(styleEl);
    }
    const dataUrl = loadCustomBackground();
    styleEl.textContent = dataUrl
      ? `
        #page {
          background-image: url("${dataUrl}") !important;
          background-size: cover !important;
          background-position: center center !important;
          background-repeat: no-repeat !important;
          background-attachment: fixed !important;
        }
      `
      : '';
  }

  function handleCustomBackgroundFile(file, onDone) {
    if (!file) return;
    if (file.size > CUSTOM_BG_MAX_FILE_SIZE) {
      alert(t('alert.imageTooLarge'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (!isValidBackground(reader.result)) {
        alert(t('alert.imageReadFailed'));
        return;
      }
      if (!saveCustomBackground(reader.result)) {
        alert(t('alert.imageSaveFailed'));
        return;
      }
      applyCustomBackground();
      if (onDone) onDone();
    };
    reader.onerror = () => alert(t('alert.imageReadFailed'));
    reader.readAsDataURL(file);
  }

  // Masque le bloc superposé sur chaque bâtiment de la carte (temps restant
  // de production + note + taux d'occupation). Les trois infos vivent dans
  // le même conteneur généré par le jeu (confirmé par capture d'écran),
  // donc une seule règle CSS suffit à les masquer ensemble.
  function applyMapOverlayVisibility() {
    let styleEl = document.getElementById('kc-map-overlay-style');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'kc-map-overlay-style';
      document.head.appendChild(styleEl);
    }
    const settings = loadSettings();
    styleEl.textContent = settings.hideBuildingOverlay
      ? `
        .css-19nouqw {
          display: none !important;
        }
      `
      : '';
  }

  // Ingrédients de restaurant (kind IDs internes du jeu) — utilisés pour
  // mettre en avant les événements marché qui te concernent directement,
  // uniquement si le joueur a activé "Je possède des restaurants" dans les
  // Options. Sans ça, aucune utilité pour les autres types de joueurs.
  const RESTAURANT_INGREDIENT_IDS = new Set([
    117, 119, 121, 122, 123, 124, 125, 126, 129, 130, 131, 132, 134, 142, 143,
  ]);

  // Données des saisons — confirmées sur la page encyclopédie officielle du
  // jeu (/fr/encyclopedia/{realm}/seasons/), qui ne passe pas par une API
  // mais affiche des dates codées en dur côté client. À remettre à jour à
  // la main d'une année sur l'autre (le Ramadan en particulier suit le
  // calendrier lunaire).
  const SEASONS_DATA = {
    production: [{ nameKey: 'seasons.autumnHarvest', datesKey: null, emoji: '🎃', slug: 'production-seasons', key: 'AutumnHarvest' }],
    retail: [
      { nameKey: 'seasons.ramadan', datesKey: 'seasons.ramadanDates', emoji: '🌙', slug: 'retail-seasons', key: 'Ramadan' },
      { nameKey: 'seasons.easter', datesKey: 'seasons.easterDates', emoji: '🐰', slug: 'retail-seasons', key: 'Easter' },
      { nameKey: 'seasons.summer', datesKey: 'seasons.summerDates', emoji: '🍦', slug: 'retail-seasons', key: 'Summer' },
      { nameKey: 'seasons.halloween', datesKey: 'seasons.halloweenDates', emoji: '🎃', slug: 'retail-seasons', key: 'Halloween' },
      { nameKey: 'seasons.xmas', datesKey: 'seasons.xmasDates', emoji: '🎄', slug: 'retail-seasons', key: 'Xmas' },
    ],
  };

  // Modérateurs francophones de la communauté — profils en jeu pour les
  // contacter directement en cas de besoin.
  const MODERATORS_DATA = [
    { name: 'Fuego Corp', url: 'https://www.simcompanies.com/fr/company/0/Fuego-Corp/' },
    { name: 'Tools and Co', url: 'https://www.simcompanies.com/fr/company/0/Tools-and-Co/' },
  ];

  // Outils externes communautaires — simples liens de référence, pas du code.
  const EXTERNAL_TOOLS_DATA = [
    { name: 'SimcoTools', url: 'https://simcotools.com/fr/' },
    { name: 'Cooper Inc', url: 'https://cooperinc.xyz/' },
    { name: 'Simcolike', url: 'https://simcolike.online/' },
    { name: 'SimcoGuides', url: 'https://simcoguides.online/' },
    { name: 'SC Dibbleganger', url: 'https://sc.dibbleganger.com/' },
  ];

  const STYLE = `
    .kc-panel {
      position: fixed;
      top: 108px;
      right: 16px;
      background: #15181E;
      color: #EEF0F4;
      border-radius: 12px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      z-index: 2147483000;
      transform-origin: top right;
      transform: scale(0.96);
      opacity: 0;
      pointer-events: none;
      max-width: calc(100vw - 48px);
      max-height: 80vh;
      max-height: min(80vh, calc(100dvh - 124px));
      overflow-y: auto;
      overscroll-behavior: contain;
      outline: none;
      visibility: hidden; /* sinon la touche Tab parcourt des panneaux invisibles */
      transition: transform 0.18s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.18s ease, visibility 0s linear 0.18s;
    }
    .kc-panel.kc-open {
      transform: scale(1);
      opacity: 1;
      pointer-events: auto;
      visibility: visible;
      transition-delay: 0s;
    }
    .kc-panel-title {
      padding: 13px 16px 4px;
      font-size: 15px;
      font-weight: 600;
      color: #EEF0F4;
      background: #15181E;
      display: block;
      position: sticky;
      top: 0;
      z-index: 1;
    }
    .kc-panel-footer {
      display: flex;
      position: sticky;
      bottom: 0;
      background: #15181E;
    }
    .kc-btn {
      appearance: none;
      border: 1px solid #3A414D;
      background: transparent;
      color: #EEF0F4;
      font-size: 12px;
      padding: 6px 14px;
      border-radius: 8px;
      cursor: pointer;
      transition: background 0.15s ease;
    }
    .kc-btn:hover {
      background: #20252E;
    }
    .kc-btn:focus-visible {
      outline: 2px solid #F5A83C;
      outline-offset: 2px;
    }
    .kc-field {
      background: #20252E;
      border: 1px solid #3A414D;
      border-radius: 8px;
      color: #EEF0F4;
      font-size: 12px;
    }
    .kc-empty {
      font-size: 12px;
      color: #AEB4C0;
    }
    .kc-panel-controls {
      display: flex;
      gap: 8px;
    }
    #kc-xp-toggle {
      position: fixed;
      top: 64px;
      right: 64px;
      height: 20px;
      padding: 0 14px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: rgba(232, 163, 61, 0.5);
      border: none;
      border-radius: 8px;
      box-shadow: none;
      color: #FFFFFF;
      font-family: "Roboto Condensed", "Arial Narrow", sans-serif-condensed, sans-serif;
      font-size: 14px;
      font-weight: 400;
      line-height: 20px;
      cursor: pointer;
      z-index: 2147483000;
      transition: background 0.15s ease;
    }
    #kc-xp-toggle:hover {
      background: rgba(232, 163, 61, 0.7);
    }
    #kc-xp-toggle:focus-visible {
      outline: 2px solid #EEF0F4;
      outline-offset: 2px;
    }
    #kc-menu-btn {
      position: fixed;
      top: 64px;
      right: 16px;
      width: 40px;
      height: 40px;
      padding: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      background: rgba(21, 24, 30, 0.72);
      border: 1px solid #4A5364;
      border-radius: 10px;
      color: #C3CAD9;
      cursor: pointer;
      z-index: 2147483000;
      transition: color 0.15s ease, border-color 0.15s ease, background 0.15s ease;
    }
    #kc-menu-btn svg {
      width: 24px;
      height: 24px;
      display: block;
    }
    #kc-menu-btn:hover,
    #kc-menu-btn.kc-open {
      color: #F5A83C;
      border-color: #F5A83C;
      background: #15181E;
    }
    #kc-menu-btn:focus-visible {
      outline: 2px solid #F5A83C;
      outline-offset: -2px;
    }
    /* Point orange : un bâtiment attend d'être relancé */
    #kc-menu-btn.kc-has-ready:not(.kc-open)::after {
      content: '';
      position: absolute;
      top: -4px;
      right: -4px;
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: #F5A83C;
    }
    #kc-menu-panel {
      width: 232px;
      background: #0D0F13;
      scrollbar-width: none;
      transform: none;
    }
    #kc-menu-panel::-webkit-scrollbar {
      display: none;
    }
    #kc-menu-panel.kc-open {
      transform: none;
      animation: kc-unfold 0.2s ease-out;
    }
    @keyframes kc-unfold {
      from { clip-path: inset(0 0 100% 0); }
      to { clip-path: inset(0 0 0 0); }
    }
    #kc-menu-list {
      list-style: none;
      margin: 0;
      padding: 4px 0;
    }
    #kc-menu-list button {
      display: flex;
      align-items: center;
      gap: 8px;
      height: 34px;
      padding: 0 0 0 14px;
      font-size: 13px;
      cursor: pointer;
      width: 100%;
      border: none;
      background: transparent;
      color: inherit;
      font-family: inherit;
      text-align: left;
    }
    #kc-menu-list button:hover {
      background: #1D212A;
    }
    #kc-menu-list svg {
      flex: 0 0 18px;
      width: 18px;
      height: 18px;
      margin-right: 13px;
      color: #B9BFCA;
    }
    .kc-menu-label {
      flex: 1;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .kc-menu-hint {
      font-size: 12px;
      color: #F5A83C;
      white-space: nowrap;
    }
    #kc-menu-list button[aria-pressed='true'] svg {
      color: #F5A83C;
    }
    /* Un outil est ouvert : la liste se réduit à ses icônes */
    #kc-menu-panel.kc-rail {
      width: 44px;
    }
    .kc-rail .kc-menu-label,
    .kc-rail .kc-menu-hint,
    .kc-rail #kc-menu-phase {
      display: none;
    }
    .kc-rail #kc-menu-list button {
      padding-left: 13px;
    }
    .kc-panel.kc-beside {
      right: 68px;
      max-width: calc(100vw - 84px);
    }
    #kc-menu-tip {
      position: fixed;
      right: 66px;
      height: 28px;
      line-height: 28px;
      padding: 0 10px;
      border-radius: 7px;
      background: #EEF0F4;
      color: #15181E;
      font: 500 12px/28px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      white-space: nowrap;
      pointer-events: none;
      z-index: 2147483002;
    }
    #kc-home-panel {
      width: 292px;
    }
    #kc-home-body {
      padding: 6px 16px 12px;
    }
    #kc-home-tiles {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }
    .kc-home-tile,
    .kc-home-row {
      appearance: none;
      border: none;
      color: inherit;
      font-family: inherit;
      text-align: left;
      cursor: pointer;
    }
    .kc-home-tile {
      display: flex;
      flex-direction: column;
      gap: 3px;
      padding: 10px 11px;
      border-radius: 9px;
      background: #20252E;
      font-size: 12px;
      line-height: 1.35;
    }
    .kc-home-tile span {
      color: #AEB4C0;
    }
    .kc-home-tile strong {
      font-size: 15px;
      font-weight: 600;
      overflow-wrap: anywhere;
    }
    .kc-home-tile.kc-ready {
      background: #F5A83C;
      color: #1E1405;
    }
    .kc-home-tile.kc-ready span {
      color: inherit;
    }
    #kc-home-body h3 {
      margin: 14px 0 4px;
      font-size: 12px;
      font-weight: 500;
      color: #AEB4C0;
    }
    .kc-home-row {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      min-height: 34px;
      padding: 4px 0;
      border-top: 1px solid #262B35;
      background: transparent;
      font-size: 13px;
    }
    .kc-home-row:hover .kc-home-name {
      text-decoration: underline;
    }
    .kc-home-name {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .kc-home-value {
      font-weight: 500;
      font-variant-numeric: tabular-nums;
    }
    .kc-home-tile:focus-visible,
    .kc-home-row:focus-visible {
      outline: 2px solid #EEF0F4;
      outline-offset: -2px;
    }
    #kc-toast {
      position: fixed;
      right: 24px;
      bottom: 24px;
      width: 340px;
      max-width: calc(100vw - 48px);
      background: #15181E;
      color: #EEF0F4;
      border-radius: 12px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      z-index: 2147483000;
      transform: translateX(140%);
      opacity: 0;
      transition: transform 0.5s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.5s ease;
    }
    #kc-toast.kc-visible {
      transform: translateX(0);
      opacity: 1;
    }
    #kc-toast-body {
      padding: 16px;
    }
    #kc-toast-title {
      margin: 0 0 8px;
      font-size: 16px;
      font-weight: 600;
      color: #EEF0F4;
    }
    .kc-toast-text {
      margin: 0;
      font-size: 13px;
      line-height: 1.5;
      color: #C7D0DB;
    }
    #kc-toast-footer {
      justify-content: flex-end;
      padding: 0 16px 16px;
    }
    #kc-xp-panel {
      width: 300px;
    }
    #kc-xp-body {
      padding: 16px;
    }
    #kc-xp-level {
      margin: 0 0 12px;
      font-size: 16px;
      font-weight: 600;
    }
    #kc-xp-track {
      height: 6px;
      background: #20252E;
      border: 1px solid #3A414D;
      margin-bottom: 6px;
    }
    #kc-xp-fill {
      height: 100%;
      background: #F5A83C;
      width: 0%;
      transition: width 0.4s ease;
    }
    #kc-xp-progress-text {
      margin: 0 0 14px;
      font-size: 12px;
      color: #AEB4C0;
    }
    #kc-xp-rate,
    #kc-xp-eta {
      margin: 0 0 4px;
      font-size: 13px;
      color: #C7D0DB;
    }
    #kc-xp-rate span,
    #kc-xp-eta span {
      color: #EEF0F4;
      font-weight: 600;
    }
    .kc-xp-stale {
      font-size: 11px;
      color: #AEB4C0;
      font-style: italic;
    }
    #kc-xp-history {
      margin-top: 10px;
      padding-top: 10px;
      border-top: 1px solid #20252E;
    }
    #kc-xp-history-label {
      margin: 0 0 6px;
      font-size: 11px;
      color: #AEB4C0;
    }
    #kc-xp-sparkline {
      display: block;
      width: 100%;
      height: 40px;
    }
    #kc-xp-history-empty {
      margin: 0;
      font-size: 11px;
      color: #AEB4C0;
      display: none;
    }
    #kc-xp-recreational:not(:empty) {
      margin-top: 10px;
      padding-top: 10px;
      border-top: 1px solid #20252E;
    }
    .kc-xp-recreational-label {
      margin: 0 0 6px;
      font-size: 11px;
      color: #AEB4C0;
    }
    .kc-xp-recreational-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 6px;
      font-size: 12px;
      color: #C7D0DB;
    }
    .kc-xp-recreational-row input {
      width: 48px;
      background: #20252E;
      border: 1px solid #3A414D;
      color: #EEF0F4;
      font-size: 12px;
      padding: 3px 6px;
    }
    #kc-xp-footer {
      justify-content: space-between;
      padding: 12px 16px 16px;
    }
    #kc-moderators-panel {
      width: 280px;
    }
    #kc-moderators-body {
      padding: 4px 0;
    }
    .kc-moderator-row {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 10px 16px;
      color: #EEF0F4;
      text-decoration: none;
      border-bottom: 1px solid #20252E;
    }
    .kc-moderator-row:last-child {
      border-bottom: none;
    }
    .kc-moderator-row:hover {
      background: #20252E;
    }
    .kc-moderator-name {
      font-size: 13px;
      font-weight: 600;
    }
    .kc-moderator-sub {
      font-size: 11px;
      color: #AEB4C0;
    }
    #kc-moderators-footer {
      justify-content: flex-end;
      padding: 8px 16px 16px;
    }
    #kc-externaltools-panel {
      width: 280px;
    }
    #kc-externaltools-body {
      padding: 4px 0;
    }
    #kc-externaltools-footer {
      justify-content: flex-end;
      padding: 8px 16px 16px;
    }
    #kc-events-panel {
      width: 380px;
    }
    #kc-events-body {
      padding: 4px 8px;
    }
    #kc-events-empty {
      padding: 16px;
    }
    .kc-events-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
    }
    .kc-events-table thead th {
      text-align: left;
      padding: 6px 8px;
      font-size: 10px;
      font-weight: 600;
      color: #AEB4C0;
      border-bottom: 1px solid #3A414D;
      position: sticky;
      top: 0;
      background: #15181E;
    }
    .kc-events-table thead th:not(:first-child) {
      text-align: right;
    }
    .kc-event-row td {
      padding: 7px 8px;
      border-bottom: 1px solid #20252E;
      white-space: nowrap;
    }
    .kc-event-row:last-child td {
      border-bottom: none;
    }
    .kc-event-resource {
      color: #EEF0F4;
      white-space: normal !important;
    }
    .kc-event-modifier {
      font-weight: 700;
      text-align: right;
    }
    .kc-event-modifier.kc-positive {
      color: #6FBF73;
    }
    .kc-event-modifier.kc-negative {
      color: #E06B6B;
    }
    .kc-event-until,
    .kc-event-since {
      color: #AEB4C0;
      text-align: right;
    }
    .kc-event-tag {
      font-size: 11px;
    }
    #kc-events-footer {
      justify-content: space-between;
      padding: 8px 16px 16px;
    }
    #kc-options-panel {
      width: 300px;
    }
    #kc-options-body {
      padding: 16px;
    }
    #kc-options-footer {
      justify-content: flex-end;
      padding: 0 16px 16px;
    }
    #kc-customization-panel {
      width: 300px;
    }
    #kc-customization-body {
      padding: 16px;
    }
    #kc-customization-backup-row {
      display: flex;
      gap: 8px;
      margin-bottom: 4px;
    }
    #kc-customization-backup-row .kc-options-reset-btn {
      margin-top: 0;
      flex: 1;
      text-align: center;
    }
    #kc-customization-import-label {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      position: relative;
      overflow: hidden;
    }
    #kc-customization-import-label input[type='file'] {
      position: absolute;
      inset: 0;
      opacity: 0;
      cursor: pointer;
    }
    .kc-options-row {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 13px;
      color: #EEF0F4;
      cursor: pointer;
    }
    .kc-options-row input {
      accent-color: #F5A83C;
      width: 15px;
      height: 15px;
      cursor: pointer;
    }
    .kc-options-hint {
      margin: 10px 0 0;
      font-size: 11px;
      line-height: 1.5;
      color: #AEB4C0;
    }
    .kc-options-hue-row {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-top: 8px;
    }
    .kc-options-hue-row input[type='range'] {
      flex: 1;
      accent-color: #F5A83C;
    }
    #kc-customization-hue-value {
      font-size: 12px;
      color: #EEF0F4;
      min-width: 32px;
      text-align: right;
    }
    .kc-options-chat-colors-grid {
      margin-top: 8px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .kc-options-color-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 12px;
      color: #C7D0DB;
      cursor: pointer;
    }
    .kc-options-color-row input[type='color'] {
      width: 32px;
      height: 22px;
      padding: 0;
      border: 1px solid #3A414D;
      background: transparent;
      cursor: pointer;
    }
    .kc-options-color-row input[type='color']:disabled {
      cursor: not-allowed;
      opacity: 0.5;
    }
    .kc-options-color-controls {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }
    .kc-options-alpha-slider {
      width: 50px;
      accent-color: #F5A83C;
      cursor: pointer;
    }
    .kc-options-alpha-slider:disabled {
      cursor: not-allowed;
      opacity: 0.5;
    }
    .kc-options-reset-btn {
      appearance: none;
      margin-top: 8px;
      border: 1px solid #3A414D;
      background: transparent;
      color: #EEF0F4;
      font-size: 11px;
      padding: 5px 10px;
      cursor: pointer;
      transition: background 0.15s ease;
    }
    .kc-options-reset-btn:hover:not(:disabled) {
      background: #20252E;
    }
    .kc-options-reset-btn:disabled {
      cursor: not-allowed;
      opacity: 0.5;
    }
    #kc-customization-footer {
      justify-content: flex-end;
      padding: 0 16px 16px;
    }
    .kc-vwap-badge {
      display: inline-block;
      margin-left: 8px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 11px;
      font-weight: 600;
      padding: 1px 6px;
      border-radius: 4px;
      white-space: nowrap;
      vertical-align: middle;
      text-decoration: none;
      cursor: pointer;
    }
    .kc-vwap-badge.kc-vwap-cheap {
      color: #6FBF73;
      background: rgba(111, 191, 115, 0.15);
    }
    .kc-vwap-badge.kc-vwap-expensive {
      color: #E06B6B;
      background: rgba(224, 107, 107, 0.15);
    }
    #kc-realmstats-panel {
      width: 320px;
    }
    #kc-realmstats-summary {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 12px 16px 8px;
    }
    #kc-realmstats-total {
      font-size: 13px;
      color: #C7D0DB;
    }
    #kc-realmstats-total strong {
      color: #EEF0F4;
    }
    .kc-phase-badge {
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      padding: 2px 8px;
      border-radius: 999px;
    }
    .kc-phase-boom {
      color: #6FBF73;
      background: rgba(111, 191, 115, 0.15);
    }
    .kc-phase-normal {
      color: #F5A83C;
      background: rgba(232, 163, 61, 0.15);
    }
    .kc-phase-recession {
      color: #E06B6B;
      background: rgba(224, 107, 107, 0.15);
    }
    #kc-realmstats-controls {
      padding: 0 16px 12px;
    }
    #kc-realmstats-search {
      flex: 1;
      padding: 5px 8px;
    }
    #kc-realmstats-sort {
      padding: 5px 4px;
    }
    #kc-realmstats-list {
      padding: 0 16px 16px;
    }
    .kc-realmstats-row {
      margin-bottom: 10px;
    }
    .kc-realmstats-row-top {
      display: flex;
      justify-content: space-between;
      font-size: 12px;
      margin-bottom: 4px;
    }
    .kc-realmstats-row-name {
      color: #EEF0F4;
    }
    .kc-realmstats-row-value {
      color: #AEB4C0;
    }
    .kc-realmstats-bar-track {
      height: 6px;
      background: #20252E;
      border-radius: 3px;
      overflow: hidden;
    }
    .kc-realmstats-bar-fill {
      height: 100%;
      background: #F5A83C;
    }
    #kc-realmstats-empty {
      padding: 16px;
    }
    #kc-realmstats-footer {
      justify-content: space-between;
      padding: 8px 16px 16px;
    }
    #kc-seasons-panel {
      width: 300px;
    }
    #kc-seasons-body {
      padding: 12px 16px 4px;
    }
    .kc-seasons-group-title {
      margin: 8px 0 6px;
      font-size: 11px;
      color: #AEB4C0;
    }
    .kc-season-card {
      display: flex;
      align-items: center;
      gap: 10px;
      background: #20252E;
      border-radius: 4px;
      padding: 10px 12px;
      margin-bottom: 8px;
      text-decoration: none;
      color: inherit;
      transition: background 0.15s ease;
    }
    .kc-season-card:hover {
      background: #2A303A;
    }
    .kc-season-emoji {
      font-size: 22px;
      line-height: 1;
    }
    .kc-season-info {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .kc-season-name {
      font-size: 13px;
      font-weight: 600;
      color: #EEF0F4;
    }
    .kc-season-dates {
      font-size: 11px;
      color: #AEB4C0;
    }
    #kc-seasons-footer {
      justify-content: flex-end;
      padding: 4px 16px 16px;
    }
    #kc-prices-hint {
      margin: 8px 16px 0;
      font-size: 11px;
      color: #AEB4C0;
    }
    #kc-prices-controls {
      padding: 10px 16px 8px;
    }
    #kc-prices-search {
      flex: 1;
      padding: 5px 8px;
    }
    #kc-prices-sort {
      padding: 5px 4px;
    }
    #kc-prices-body {
      padding: 0 8px;
    }
    #kc-prices-empty {
      padding: 10px 8px 16px;
    }
    .kc-prices-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
    }
    .kc-prices-table thead th {
      text-align: left;
      padding: 6px 8px;
      font-size: 10px;
      font-weight: 600;
      color: #AEB4C0;
      border-bottom: 1px solid #3A414D;
    }
    .kc-prices-table thead th:not(:first-child) {
      text-align: right;
    }
    .kc-prices-table td {
      padding: 6px 8px;
      border-bottom: 1px solid #20252E;
    }
    .kc-price-resource {
      color: #EEF0F4;
    }
    .kc-price-resource a {
      color: inherit;
      text-decoration: none;
    }
    .kc-price-resource a:hover {
      color: #F5A83C;
      text-decoration: underline;
    }
    .kc-price-value {
      color: #AEB4C0;
      text-align: right;
      white-space: nowrap;
    }
    .kc-price-trend {
      text-align: right;
      font-weight: 700;
    }
    .kc-price-trend.kc-positive {
      color: #6FBF73;
    }
    .kc-price-trend.kc-negative {
      color: #E06B6B;
    }
    #kc-prices-footer {
      justify-content: space-between;
      padding: 8px 16px 16px;
    }
    #kc-buildings-panel {
      width: 320px;
    }
    #kc-buildings-controls {
      padding: 12px 16px;
    }
    #kc-buildings-search {
      flex: 1;
      padding: 5px 8px;
    }
    #kc-buildings-sort {
      padding: 5px 4px;
    }
    #kc-buildings-list {
      padding: 0 16px 16px;
    }
    .kc-building-row {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 7px 0;
      border-bottom: 1px solid #20252E;
      text-decoration: none;
      color: inherit;
    }
    .kc-building-row:last-child {
      border-bottom: none;
    }
    .kc-building-name {
      flex: 1;
      font-size: 12px;
      color: #EEF0F4;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .kc-building-remaining {
      font-size: 11px;
      color: #AEB4C0;
      white-space: nowrap;
    }
    .kc-phase-recreational {
      color: #58A8CF;
      background: rgba(88, 168, 207, 0.15);
    }
    #kc-buildings-empty {
      padding: 16px;
    }
    #kc-buildings-footer {
      justify-content: space-between;
      padding: 8px 16px 16px;
    }
    #kc-changelog-panel {
      width: 360px;
    }
    #kc-changelog-list {
      padding: 4px 16px 0;
    }
    .kc-changelog-version {
      padding: 10px 0;
      border-bottom: 1px solid #20252E;
    }
    .kc-changelog-version:last-child {
      border-bottom: none;
    }
    .kc-changelog-version-title {
      margin: 0 0 6px;
      font-size: 13px;
      font-weight: 600;
      color: #F5A83C;
    }
    .kc-changelog-version ul {
      margin: 0;
      padding-left: 18px;
      font-size: 12px;
      line-height: 1.5;
      color: #C7D0DB;
    }
    .kc-changelog-version li {
      margin-bottom: 4px;
    }
    #kc-changelog-footer {
      justify-content: flex-end;
      padding: 8px 16px 16px;
    }
    #kc-notes-panel {
      width: 360px;
    }
    #kc-notes-tabs {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
      padding: 10px 16px 0;
    }
    .kc-notes-tab {
      appearance: none;
      max-width: 120px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      background: #20252E;
      border: 1px solid #3A414D;
      color: #AEB4C0;
      font-size: 12px;
      padding: 4px 10px;
      cursor: pointer;
    }
    .kc-notes-tab:hover {
      color: #EEF0F4;
    }
    .kc-notes-tab.kc-active {
      background: #F5A83C;
      border-color: #F5A83C;
      color: #15181E;
      font-weight: 600;
    }
    .kc-notes-add {
      padding: 4px 9px;
    }
    #kc-notes-body {
      padding: 10px 16px 0;
    }
    #kc-notes-text {
      box-sizing: border-box;
      width: 100%;
      height: 220px;
      resize: vertical;
      background: #20252E;
      border: 1px solid #3A414D;
      color: #EEF0F4;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 13px;
      line-height: 1.45;
      padding: 8px;
    }
    #kc-notes-text:focus {
      outline: 2px solid #F5A83C;
      outline-offset: 1px;
    }
    #kc-notes-backup-row {
      display: flex;
      gap: 8px;
      margin-top: 8px;
    }
    #kc-notes-backup-row .kc-options-reset-btn {
      margin-top: 0;
      flex: 1;
      text-align: center;
    }
    #kc-notes-import-label {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      position: relative;
      overflow: hidden;
    }
    #kc-notes-import-label input[type='file'] {
      position: absolute;
      inset: 0;
      opacity: 0;
      cursor: pointer;
    }
    #kc-notes-footer {
      justify-content: space-between;
      gap: 8px;
      padding: 8px 16px 16px;
    }
    #kc-notes-delete:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }
    .kc-notes-tab:focus-visible {
      outline: 2px solid #F5A83C;
      outline-offset: 2px;
    }
    #kc-calc {
      position: fixed;
      left: 24px;
      top: 140px;
      width: 232px;
      background: #15181E;
      color: #EEF0F4;
      border-radius: 12px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      z-index: 2147482999;
      user-select: none;
      outline: none;
    }
    #kc-calc-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 6px 6px 6px 12px;
      background: #20252E;
      border-bottom: 1px solid #3A414D;
      cursor: grab;
      touch-action: none;
    }
    #kc-calc-header.kc-dragging {
      cursor: grabbing;
    }
    #kc-calc-title {
      font-family: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace;
      font-size: 11px;
      letter-spacing: 0.02em;
      color: #AEB4C0;
    }
    #kc-calc-close {
      appearance: none;
      width: 22px;
      height: 22px;
      padding: 0;
      border: none;
      background: transparent;
      color: #AEB4C0;
      font-size: 18px;
      line-height: 1;
      cursor: pointer;
    }
    #kc-calc-close:hover {
      color: #EEF0F4;
      background: rgba(224, 107, 107, 0.35);
    }
    #kc-calc-close:focus-visible {
      outline: 2px solid #F5A83C;
    }
    #kc-calc-screen {
      padding: 10px 12px 6px;
      text-align: right;
      background: #15181E;
    }
    #kc-calc-expr {
      min-height: 16px;
      font-size: 12px;
      color: #AEB4C0;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    #kc-calc-display {
      font-size: 26px;
      font-weight: 600;
      line-height: 1.25;
      white-space: nowrap;
      overflow: hidden;
      font-variant-numeric: tabular-nums;
    }
    #kc-calc-display.kc-calc-small {
      font-size: 17px;
      line-height: 1.9;
    }
    #kc-calc-keys {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 4px;
      padding: 6px 8px 10px;
    }
    .kc-calc-key {
      appearance: none;
      height: 38px;
      border: 1px solid #3A414D;
      background: #20252E;
      color: #EEF0F4;
      font-size: 15px;
      cursor: pointer;
      transition: background 0.12s ease;
    }
    .kc-calc-key:hover {
      background: #2A303A;
    }
    .kc-calc-key:active {
      background: #2A303A;
    }
    .kc-calc-fn {
      color: #AEB4C0;
    }
    .kc-calc-op {
      color: #F5A83C;
      font-weight: 600;
    }
    .kc-calc-eq {
      background: #F5A83C;
      border-color: #F5A83C;
      color: #15181E;
      font-weight: 700;
    }
    .kc-calc-eq:hover {
      background: #F0B35A;
    }
    .kc-calc-key:focus-visible {
      outline: 2px solid #F5A83C;
      outline-offset: 1px;
    }
    #kc-menu-list button:focus-visible {
      outline: 2px solid #F5A83C;
      outline-offset: -2px;
    }
    .kc-diag-row {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      padding: 6px 0;
      font-size: 12px;
      border-bottom: 1px solid #20252E;
    }
    .kc-diag-ok {
      color: #6FBF73;
    }
    .kc-diag-off {
      color: #AEB4C0;
    }
    .kc-diag-warn {
      color: #E06B6B;
    }
    .kc-diag-state {
      text-align: right;
      flex-shrink: 0;
    }
    #kc-margin-panel {
      width: 340px;
    }
    #kc-prices-panel {
      width: 340px;
    }
    #kc-prices-body thead th:nth-child(2) {
      text-align: left;
    }
    #kc-margin-body {
      padding: 12px 16px;
    }
    .kc-margin-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-top: 8px;
      font-size: 12px;
    }
    .kc-margin-row .kc-field {
      box-sizing: border-box;
      flex: 0 0 150px;
      width: 150px;
    }
    #kc-margin-result {
      margin-top: 14px;
    }
    #kc-margin-result td:not(:first-child),
    .kc-price-value {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .kc-best td:first-child::after {
      content: ' ★';
      color: #F5A83C;
    }
    #kc-margin-footer {
      display: flex;
      justify-content: space-between;
      padding: 8px 16px 16px;
    }
    .kc-icon-btn,
    .kc-link-btn {
      appearance: none;
      border: none;
      background: transparent;
      color: #AEB4C0;
      font: inherit;
      line-height: 1;
      padding: 4px;
      cursor: pointer;
    }
    .kc-link-btn {
      color: inherit;
      padding: 0;
    }
    .kc-link-btn:hover {
      text-decoration: underline;
    }
    .kc-icon-btn.kc-on {
      color: #F5A83C;
    }
    [data-alert]:not(.kc-on) {
      filter: grayscale(1);
      opacity: 0.45;
    }
    .kc-icon-btn:focus-visible,
    .kc-link-btn:focus-visible,
    .kc-theme-btn:focus-visible,
    #kc-next:focus-visible {
      outline: 2px solid #F5A83C;
      outline-offset: 1px;
    }
    .kc-prices-table td.kc-price-star {
      width: 1px;
      padding: 2px;
    }
    .kc-alert-editor td {
      background: #20252E;
    }
    .kc-alert-editor label {
      display: inline-block;
      margin: 0 8px 6px 0;
      font-size: 11px;
    }
    .kc-alert-editor .kc-field {
      width: 70px;
    }
    .kc-block-field {
      display: block;
      width: 100%;
      margin-top: 8px;
    }
    #kc-notes-reminder-row,
    #kc-theme-code-row {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-top: 8px;
      font-size: 12px;
    }
    #kc-notes-reminder {
      flex: 1;
      min-width: 0;
      color-scheme: dark;
    }
    #kc-theme-code {
      flex: 1;
      min-width: 0;
    }
    #kc-theme-code-row .kc-btn {
      padding: 5px 8px;
    }
    #kc-theme-list {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 8px;
    }
    .kc-theme-btn {
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      border: 1px solid;
      font-size: 11px;
      padding: 5px 9px;
      cursor: pointer;
    }
    .kc-theme-btn span {
      width: 9px;
      height: 9px;
      border-radius: 50%;
    }
    #kc-next {
      position: fixed;
      top: 112px;
      right: 16px;
      max-width: calc(100vw - 32px);
      padding: 6px 12px;
      border: 1px solid #3A414D;
      background: rgba(21, 24, 30, 0.92);
      color: #EEF0F4;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 12px;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      cursor: pointer;
      touch-action: none;
      z-index: 2147482998;
    }
    #kc-next.kc-ready {
      border-color: #6FBF73;
    }
    #kc-calc-pick {
      margin-left: auto;
      font-size: 16px;
    }
    .kc-picking,
    .kc-picking * {
      cursor: crosshair !important;
    }
    .kc-panel-controls > * {
      flex: 1 1 0;
      min-width: 0; /* sinon la liste de tri dépasse du panneau */
    }
    .kc-options-reset-btn,
    .kc-notes-tab,
    #kc-notes-text,
    .kc-calc-key,
    .kc-theme-btn,
    #kc-next {
      border-radius: 8px;
    }
    #kc-margin-body .kc-field,
    #kc-notes-reminder {
      padding: 4px 6px;
      border-radius: 6px;
    }
    #kc-calc-header {
      background: transparent;
      border-bottom: none;
    }
    #kc-calc-title {
      font: 600 13px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      letter-spacing: normal;
      color: #EEF0F4;
    }
    /* À sa place d'origine, l'étiquette dépasserait derrière la liste ouverte */
    #kc-menu-panel.kc-open ~ #kc-next:not([style*='left']) {
      visibility: hidden;
    }
    /* Téléphone ou fenêtre étroite : les panneaux prennent toute la largeur */
    @media (max-width: 480px) {
      .kc-panel:not(#kc-menu-panel) {
        left: 8px;
        right: 8px;
        width: auto;
        max-width: none;
      }
      #kc-menu-panel.kc-rail,
      #kc-menu-tip {
        display: none; /* pas la place d'afficher la liste à côté du panneau */
      }
      .kc-panel input:not([type='checkbox']):not([type='range']):not([type='color']):not([type='file']),
      .kc-panel select,
      .kc-panel textarea {
        font-size: 16px; /* en dessous, iOS zoome sur la page à chaque saisie */
      }
    }
    /* Écran bas (téléphone en paysage) : on gagne la hauteur du bouton */
    @media (max-height: 420px) {
      .kc-panel {
        top: 8px;
        max-height: calc(100vh - 16px);
        z-index: 2147483001;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      #kc-toast,
      .kc-panel {
        transition: opacity 0.3s ease;
        transform: none;
      }
      #kc-menu-panel.kc-open {
        animation: none;
      }
    }
  `;

  // Échappe tout texte externe (noms de ressources/bâtiments venant de
  // SimcoTools) avant de l'insérer dans du innerHTML. Rien ne prouve que
  // SimcoTools renvoie un jour du contenu piégé, mais insérer du texte
  // tiers sans échappement est une mauvaise pratique par principe — un nom
  // contenant "<script>" ou un attribut d'événement s'exécuterait sinon
  // dans la page du jeu.
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Coque commune à tous les panneaux. Les touches frappées dedans ne
  // remontent pas au jeu (raccourcis clavier), sauf Échap qui ferme.
  function newPanel(id) {
    const panel = document.createElement('div');
    panel.id = id;
    panel.className = 'kc-panel';
    panel.tabIndex = -1;
    panel.setAttribute('role', 'dialog');
    if (id === 'kc-menu-panel') panel.setAttribute('aria-label', 'FoxTool');
    else panel.setAttribute('aria-labelledby', id.replace(/-panel$/, '-status'));
    ['keydown', 'keyup', 'keypress'].forEach((type) => {
      panel.addEventListener(type, (e) => {
        e.stopPropagation();
        if (type === 'keydown' && e.key === 'Escape') dismissPanels();
      });
    });
    return panel;
  }

  function injectStyle() {
    const styleEl = document.createElement('style');
    styleEl.id = 'kc-toolkit-style';
    styleEl.textContent = STYLE;
    document.head.appendChild(styleEl);
  }

  // --- Toast de bienvenue (affiché au premier chargement, puis rejouable via le menu) ---

  function showToast(titleKey, textKey) {
    showToastText(t(titleKey), [t(textKey)]);
  }

  function showToastText(title, lines) {
    document.getElementById('kc-toast')?.remove();
    const toast = document.createElement('div');
    toast.id = 'kc-toast';
    toast.setAttribute('role', 'status');
    toast.innerHTML = `
      <span id="kc-toast-status" class="kc-panel-title">FoxTool</span>
      <div id="kc-toast-body">
        <p id="kc-toast-title">${escapeHtml(title)}</p>
        ${lines.map((line) => `<p class="kc-toast-text">${escapeHtml(line)}</p>`).join('')}
      </div>
      <div id="kc-toast-footer" class="kc-panel-footer">
        <button id="kc-toast-close" type="button" class="kc-btn">${t('common.close')}</button>
      </div>
    `;
    document.body.appendChild(toast);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => toast.classList.add('kc-visible'));
    });
    toast.querySelector('#kc-toast-close').addEventListener('click', () => {
      pendingAlerts = [];
      toast.classList.remove('kc-visible');
      setTimeout(() => toast.remove(), 500);
    });
  }

  // --- Alertes (bâtiments, prix, événements, phase, rappels) ---
  //
  // Notification du navigateur si le joueur l'a autorisée, sinon message dans
  // la page : une alerte demandée n'est jamais perdue en silence.
  const ALERTS_SHOWN_MAX = 5;
  let pendingAlerts = []; // messages pas encore fermés, regroupés dans un seul encart

  function announce(body, tag) {
    if ('Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification('FoxTool', { body, tag, icon: 'https://www.simcompanies.com/favicon.ico' });
        return;
      } catch (err) {
        // indisponible dans ce contexte (certains mobiles) : on affiche dans la page
      }
    }
    pendingAlerts = [...pendingAlerts, body].slice(-ALERTS_SHOWN_MAX);
    showToastText(t('alerts.title'), pendingAlerts);
  }

  // À appeler dans le clic du joueur, comme l'exigent les navigateurs.
  function askNotificationPermission() {
    if (!('Notification' in window)) return Promise.resolve(false);
    if (Notification.permission !== 'default') return Promise.resolve(Notification.permission === 'granted');
    return Promise.resolve(Notification.requestPermission()).then((permission) => permission === 'granted');
  }

  // Plusieurs onglets du jeu peuvent être ouverts : un seul fait la demande.
  const POLL_CLAIMS_KEY = 'kc_poll_claims_v1';

  function claimPoll(name, intervalMs) {
    const claims = parseJson(readLocal(POLL_CLAIMS_KEY), {});
    const now = Date.now();
    if (now - (claims[name] || 0) < intervalMs) return false;
    claims[name] = now;
    writeLocal(POLL_CLAIMS_KEY, JSON.stringify(claims));
    return true;
  }

  // --- Changelog intégré ---
  //
  // À chaque mise à jour (numéro de @version différent de celui déjà vu),
  // un petit encart liste les nouveautés — pour éviter les retours "ça a
  // changé, je comprends pas pourquoi". Une entrée par version, à
  // compléter à la main à chaque release ; une version sans entrée ne
  // déclenche simplement rien.
  const CHANGELOG = {
    '1.23.0': {
      fr: [
        'Nouveau panneau "Bâtiments" : vue d\'ensemble triable de tous les bâtiments de la carte (statut, temps restant).',
        'Notifications du navigateur quand une construction/amélioration ou une production se termine (à activer dans Options).',
        'Petit graphique de progression XP sur les 12 dernières heures, dans le calculateur XP.',
        '3 nouveaux outils externes : Simcolike, SimcoGuides, SC Dibbleganger.',
      ],
      en: [
        'New "Buildings" panel: sortable overview of every building on the map (status, time left).',
        'Browser notifications when a construction/upgrade or a production run finishes (enable it in Options).',
        'Small XP progress graph over the last 12 hours, in the XP calculator.',
        '3 new external tools: Simcolike, SimcoGuides, SC Dibbleganger.',
      ],
    },
    '1.24.0': {
      fr: ['Renommage : "Karmine Tool" devient "FoxTool", suite au changement d\'identité en jeu de son auteur (désormais The Fox).'],
      en: ['Rename: "Karmine Tool" is now "FoxTool", following its author\'s in-game identity change (now The Fox).'],
    },
    '1.25.0': {
      fr: ['Personnalisation : nouvelle couleur réglable pour le fond des cartes de ressources (bandeau Nourriture, etc.).'],
      en: ['Customization: new adjustable color for the resource card background (Food ticker, etc.).'],
    },
    '1.26.0': {
      fr: ['Personnalisation : nouvelle couleur réglable pour le fond des icônes de ressource sur la page Bourse.'],
      en: ['Customization: new adjustable color for the resource icon background on the Exchange page.'],
    },
    '1.27.0': {
      fr: ['Mise à jour de l\'identité de l\'auteur : "The Fox" devient "TAMED FOX".'],
      en: ['Author identity update: "The Fox" is now "TAMED FOX".'],
    },
    '1.29.0': {
      fr: ['Retrait de la fonction "Historique de prix" (bouton 📈), instable et peu utile ; nettoyage interne du script.'],
      en: ['Removed the "Price history" feature (📈 button), unreliable and of little use; internal script cleanup.'],
    },
    '1.30.0': {
      fr: ['Nouveau : bloc-notes à onglets (menu → Bloc-notes). Jusqu\'à 10 onglets renommables, enregistrés automatiquement dans ton navigateur.'],
      en: ['New: tabbed notepad (menu → Notepad). Up to 10 renamable tabs, saved automatically in your browser.'],
    },
    '1.30.1': {
      fr: ['Correctif : le bloc-notes ne se referme plus quand on clique sur un onglet, le « + », ou qu\'on renomme/supprime un onglet.'],
      en: ['Fix: the notepad no longer closes when clicking a tab, the "+", or when renaming/deleting a tab.'],
    },
    '1.31.0': {
      fr: ['Nouveau : onglet « Nouveautés » dans le menu, avec l\'historique complet des changements. Le pop-up affiché à chaque mise à jour est supprimé.'],
      en: ['New: "What\'s new" tab in the menu, with the full change history. The popup shown on every update is removed.'],
    },
    '1.31.1': {
      fr: ['Bloc-notes : sauvegarde renforcée (double stockage, partagé entre tous les onglets et entre simcompanies.com / www.simcompanies.com) pour ne plus perdre tes notes.'],
      en: ['Notepad: stronger saving (dual storage, shared across all tabs and between simcompanies.com / www.simcompanies.com) so your notes are never lost.'],
    },
    '1.32.0': {
      fr: ['Bloc-notes : boutons Exporter / Importer pour garder une sauvegarde de tes notes dans un fichier sur ton disque.'],
      en: ['Notepad: Export / Import buttons to keep a backup of your notes as a file on your disk.'],
    },
    '1.33.0': {
      fr: ['Nouveau : calculatrice flottante (menu → Calculatrice). Déplaçable par sa barre de titre, elle reste affichée sur la carte jusqu\'à ce que tu la fermes avec la croix en haut à droite ; sa position est retenue.'],
      en: ['New: floating calculator (menu → Calculator). Drag it by its title bar; it stays on the map until you close it with the cross at the top right, and its position is remembered.'],
    },
    '1.33.1': {
      fr: ['Menu réorganisé : Modérateurs, Outils externes, Événements, Bâtiments, Statistiques, Saisons, Prix du marché, Bloc-notes, Calculatrice, Personnalisation, Options, Nouveautés.'],
      en: ['Menu reordered: Moderators, External tools, Events, Buildings, Realm stats, Seasons, Market prices, Notepad, Calculator, Customization, Options, What\'s new.'],
    },
    '1.34.0': {
      fr: ['Nouveau : option pour afficher ou masquer le bouton XP (menu → Personnalisation). Masqué, le calculateur XP reste accessible depuis le menu.'],
      en: ['New: option to show or hide the XP button (menu → Customization). When hidden, the XP calculator stays available from the menu.'],
    },
    '1.34.1': {
      fr: ['Correctif : le masquage du bouton XP est rendu plus robuste (règle CSS prioritaire).'],
      en: ['Fix: hiding the XP button is now more robust (high-priority CSS rule).'],
    },
    '1.35.0': {
      fr: [
        'Bourse et contrats : les badges VWAP s\'affichent même si SimcoTools est lent, et se recalculent quand une offre change.',
        'Couleurs : aperçu immédiat, et plus aucun réglage perdu quand on en change deux coup sur coup.',
        'Notifications : une production terminée est signalée même si tu as quitté la carte.',
        'Réglages, fond d\'écran et niveaux des bâtiments survivent maintenant à un nettoyage des cookies.',
        'Sauvegarde unique (Personnalisation) : réglages, fond d\'écran, niveaux et notes dans un seul fichier.',
        'Sécurité : les fichiers importés sont entièrement vérifiés.',
        'L\'outil réessaie tout seul si le jeu ne répond pas au chargement, et prévient s\'il est installé deux fois.',
      ],
      en: [
        'Exchange and contracts: VWAP badges now show even when SimcoTools is slow, and update when an offer changes.',
        'Colors: instant preview, and no more lost setting when changing two in a row.',
        'Notifications: a finished production is reported even if you left the map.',
        'Settings, background image and building levels now survive a cookie cleanup.',
        'Single backup (Customization): settings, background, levels and notes in one file.',
        'Security: imported files are fully checked.',
        'The tool retries by itself if the game does not answer on load, and warns you if it is installed twice.',
      ],
    },
    '1.36.0': {
      fr: [
        'Clavier : le menu et tous les panneaux s\'utilisent au clavier, et Échap ferme partout.',
        'Petits écrans : panneaux en pleine largeur et menu défilant sur téléphone.',
        'Options : nouveau bouton « Vérifier la compatibilité », utile après une mise à jour du jeu.',
        'Anglais : noms des ressources, durées et liens dans la bonne langue.',
        'Chargement allégé : les panneaux sont créés à leur ouverture, et les vérifications s\'arrêtent quand l\'onglet est caché.',
      ],
      en: [
        'Keyboard: the menu and every panel work with the keyboard, and Escape closes everywhere.',
        'Small screens: full-width panels and scrolling menu on phones.',
        'Options: new "Check compatibility" button, handy after a game update.',
        'English: resource names, durations and links now in the right language.',
        'Lighter loading: panels are created when opened, and checks pause while the tab is hidden.',
      ],
    },
    '1.37.0': {
      fr: [
        'Prix du marché : favoris (★) en tête de liste et alertes de prix (🔔).',
        'Nouveau panneau « Marge de vente » : compare la Bourse et un contrat, frais et transport compris.',
        'Prochain bâtiment libre : compteur déplaçable à l\'écran et/ou dans le titre de l\'onglet (réglable dans Options).',
        'Phase économique affichée dans le menu, avec une alerte quand elle change.',
        'Alerte quand un événement touche une ressource favorite.',
        'Bloc-notes : un rappel à la date et l\'heure de ton choix sur chaque onglet.',
        'Calculatrice : clique sur un prix de l\'outil, ou vise n\'importe quel prix du jeu avec ⌖.',
        'Personnalisation : 5 thèmes prêts à l\'emploi et un code pour partager le tien.',
        'Jeu en anglais : première prise en charge des badges VWAP et des bâtiments (à confirmer).',
      ],
      en: [
        'Market prices: favorites (★) at the top of the list and price alerts (🔔).',
        'New "Sales margin" panel: compares the Exchange and a contract, fees and transport included.',
        'Next free building: movable on-screen countdown and/or in the tab title (see Options).',
        'Economic phase shown in the menu, with an alert when it changes.',
        'Alert when an event affects a favorite resource.',
        'Notepad: a reminder at the date and time of your choice on each tab.',
        'Calculator: click a price in the tool, or pick any price in the game with ⌖.',
        'Customization: 5 ready-made themes and a code to share yours.',
        'Game in English: first support for VWAP badges and buildings (to be confirmed).',
      ],
    },
    '1.37.1': {
      fr: ['Correctif : la phase économique pouvait rester absente du menu pendant 30 minutes après l\'installation.'],
      en: ['Fix: the economic phase could stay missing from the menu for 30 minutes after installing.'],
    },
    '1.38.0': {
      fr: [
        'Nouvelle interface, plus discrète : une petite tête de renard remplace la flèche, et se déplie en liste d\'outils avec icônes.',
        'Un outil ouvert réduit la liste à ses icônes : tu passes de l\'un à l\'autre en un clic. Un second clic sur l\'icône referme l\'outil.',
        'Nouvel Accueil : phase économique, prochain bâtiment, prix favoris et rappels au même endroit.',
        'Un point orange sur le renard signale un bâtiment prêt à relancer.',
      ],
      en: [
        'New, more discreet interface: a small fox head replaces the arrow and unfolds into a list of tools with icons.',
        'Opening a tool shrinks the list to its icons, so you can switch tools in one click. Click the icon again to close the tool.',
        'New Home panel: economic phase, next building, favorite prices and reminders in one place.',
        'An orange dot on the fox means a building is ready to restart.',
      ],
    },
    '1.38.1': {
      fr: ['Un léger cadre autour de la tête de renard, pour repérer tout de suite où cliquer.'],
      en: ['A light frame around the fox head, so it is clear where to click.'],
    },
  };

  // Panneau « Nouveautés » : historique complet des changements, consultable
  // à tout moment depuis le menu (remplace l'ancien pop-up de mise à jour).
  function compareVersionsDesc(a, b) {
    const pa = a.split('.').map(Number);
    const pb = b.split('.').map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const diff = (pb[i] || 0) - (pa[i] || 0);
      if (diff !== 0) return diff;
    }
    return 0;
  }

  function renderChangelogPanel() {
    const list = document.getElementById('kc-changelog-list');
    if (!list) return;
    list.innerHTML = '';
    Object.keys(CHANGELOG)
      .sort(compareVersionsDesc)
      .forEach((version) => {
        const entries = CHANGELOG[version][currentLanguage] || CHANGELOG[version].fr || [];
        if (entries.length === 0) return;
        const block = document.createElement('div');
        block.className = 'kc-changelog-version';
        const title = document.createElement('p');
        title.className = 'kc-changelog-version-title';
        title.textContent = 'v' + version + (version === CURRENT_SCRIPT_VERSION ? ' — ' + t('changelog.current') : '');
        const ul = document.createElement('ul');
        entries.forEach((entry) => {
          const li = document.createElement('li');
          li.textContent = entry; // textContent : aucun HTML interprété
          ul.appendChild(li);
        });
        block.appendChild(title);
        block.appendChild(ul);
        list.appendChild(block);
      });
  }

  function createChangelogPanel() {
    const panel = newPanel('kc-changelog-panel');
    panel.innerHTML = `
      <span id="kc-changelog-status" class="kc-panel-title">${t('changelog.title')}</span>
      <div id="kc-changelog-list"></div>
      <div id="kc-changelog-footer" class="kc-panel-footer">
        <button id="kc-changelog-close" type="button" class="kc-btn">${t('common.close')}</button>
      </div>
    `;
    document.body.appendChild(panel);
    panel.querySelector('#kc-changelog-close').addEventListener('click', dismissPanels);
    renderChangelogPanel();
  }

  // --- Calculateur XP ---
  //
  // Principe : on interroge périodiquement l'API auth-data pour relever
  // l'XP courant, on garde un historique local (fenêtre glissante de 12h,
  // remise à zéro si le niveau change), et on en déduit une vitesse
  // moyenne d'XP/heure pour estimer le temps restant avant le niveau
  // suivant. Comme le script ne tourne que pendant que l'onglet est
  // ouvert, la collecte s'interrompt si tu fermes la page.

  const XP_SAMPLE_KEY = 'kc_xp_samples_v1';
  const XP_SAMPLE_MAX_AGE_MS = 12 * 60 * 60 * 1000; // fenêtre de 12h
  const XP_MIN_SPAN_MS = 3 * 60 * 1000; // il faut au moins 3 min d'écart pour une estimation fiable
  const XP_POLL_INTERVAL_MS = 5 * 60 * 1000; // un relevé toutes les 5 min

  function loadXpSamples() {
    const samples = parseJson(readLocal(XP_SAMPLE_KEY), []);
    return Array.isArray(samples) ? samples : [];
  }

  function saveXpSamples(samples) {
    writeLocal(XP_SAMPLE_KEY, JSON.stringify(samples));
  }

  function recordXpSample(levelInfo) {
    const now = Date.now();
    let samples = loadXpSamples();
    const last = samples[samples.length - 1];
    if (last && last.level !== levelInfo.level) {
      samples = []; // changement de niveau : on repart d'une base propre
    }
    samples.push({ t: now, level: levelInfo.level, xp: levelInfo.experience });
    samples = samples.filter((s) => now - s.t <= XP_SAMPLE_MAX_AGE_MS);
    saveXpSamples(samples);
    return samples;
  }

  function computeXpRatePerHour(samples) {
    if (samples.length < 2) return null;
    const first = samples[0];
    const last = samples[samples.length - 1];
    const elapsedMs = last.t - first.t;
    if (elapsedMs < XP_MIN_SPAN_MS) return null;
    const deltaXp = last.xp - first.xp;
    if (deltaXp <= 0) return null;
    return deltaXp / (elapsedMs / 3_600_000);
  }

  // Petit graphique (sparkline) de la progression d'XP sur la fenêtre de
  // 12h déjà collectée par recordXpSample(). Dessin canvas simple, sans
  // dépendance externe — juste une ligne reliant chaque relevé.
  function renderXpSparkline(samples) {
    const canvas = document.getElementById('kc-xp-sparkline');
    const emptyEl = document.getElementById('kc-xp-history-empty');
    if (!canvas) return;
    if (!samples || samples.length < 2) {
      canvas.style.display = 'none';
      if (emptyEl) emptyEl.style.display = '';
      return;
    }
    canvas.style.display = '';
    if (emptyEl) emptyEl.style.display = 'none';

    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const xs = samples.map((s) => s.t);
    const ys = samples.map((s) => s.xp);
    const minT = Math.min(...xs);
    const maxT = Math.max(...xs);
    const minXp = Math.min(...ys);
    const maxXp = Math.max(...ys);
    const spanT = Math.max(1, maxT - minT);
    const spanXp = Math.max(1, maxXp - minXp);
    const padding = 3;

    const points = samples.map((s) => ({
      x: padding + ((s.t - minT) / spanT) * (w - padding * 2),
      // XP croissant vers le haut : on inverse l'axe Y du canvas (0 en haut)
      y: h - padding - ((s.xp - minXp) / spanXp) * (h - padding * 2),
    }));

    ctx.beginPath();
    points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.strokeStyle = '#E8A33D';
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Zone remplie sous la courbe, légère, pour mieux lire la tendance
    ctx.lineTo(points[points.length - 1].x, h - padding);
    ctx.lineTo(points[0].x, h - padding);
    ctx.closePath();
    ctx.fillStyle = 'rgba(232, 163, 61, 0.12)';
    ctx.fill();
  }

  // 1573 → « 1j 2h 13m » (« 1d 2h 13m » en anglais)
  function formatMinutes(totalMinutes) {
    const days = Math.floor(totalMinutes / 1440);
    const hours = Math.floor((totalMinutes % 1440) / 60);
    const parts = [];
    if (days > 0) parts.push(`${days}${t('unit.day')}`);
    if (days > 0 || hours > 0) parts.push(`${hours}h`);
    parts.push(`${totalMinutes % 60}m`);
    return parts.join(' ');
  }

  function formatDuration(hours) {
    return isFinite(hours) && hours >= 0 ? formatMinutes(Math.round(hours * 60)) : '—';
  }

  const FETCH_TIMEOUT_MS = 10_000; // au-delà de 10s, on abandonne plutôt que d'attendre indéfiniment

  // Enveloppe commune pour les appels au jeu lui-même (même origine) :
  // délai maximal + vérification du statut HTTP avant de tenter de parser
  // en JSON (une page d'erreur ne parse pas proprement en JSON).
  function fetchJson(url) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    return fetch(url, { credentials: 'same-origin', signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error(`Requête échouée (statut ${res.status}) : ${url}`);
        return res.json();
      })
      .finally(() => clearTimeout(timeoutId));
  }

  function fetchAuthData() {
    return fetchJson('/api/v3/companies/auth-data/');
  }

  // --- Badges VWAP sur les contrats entrants ---
  //
  // Sur /headquarters/warehouse/incoming-contracts/, chaque contrat porte un
  // aria-label du type "Contrat entrant, 2000 Samoussa qualité 12, à 1340$
  // par unité, prix total 2680000$, de la part de fannnnnjh" — le nom de la
  // ressource est donné en toutes lettres (pas un ID), donc on le fait
  // correspondre à la liste des noms de ressources (déjà en cache pour les
  // Événements/Prix du marché) pour retrouver l'ID nécessaire au VWAP.

  // Les libellés français viennent du vrai jeu ; les anglais sont déduits de la
  // même structure et restent à confirmer (le diagnostic dit s'ils sont lus).
  const CONTRACT_ROW_SELECTOR = 'div[aria-label^="Contrat entrant"], div[aria-label^="Incoming contract"]';
  const CONTRACT_ARIA_REGEX =
    /^(?:Contrat entrant|Incoming contract),\s*\d[\d\s,.]*\s+(.+?)\s+(qualité|quality)\s*(\d+),\s*(?:à|at|for)\s*\$?\s*(\d[\d\s.,]*?)\s*\$?\s*(?:par unité|per unit|each)/i;

  // Français : "2,3" → 2.3, "1 340,5" → 1340.5. Anglais : "1,340.5" → 1340.5.
  function parseGameNumber(text, language = 'fr') {
    const compact = String(text).replace(/\s/g, '');
    if (language === 'en') return parseFloat(compact.replace(/,/g, ''));
    const lastComma = compact.lastIndexOf(',');
    const lastDot = compact.lastIndexOf('.');
    if (lastComma >= 0 && lastDot >= 0) {
      const thousands = lastComma > lastDot ? /\./g : /,/g;
      return parseFloat(compact.replace(thousands, '').replace(',', '.'));
    }
    return parseFloat(compact.replace(',', '.'));
  }

  // Langue du JEU (pas celle de l'outil) : /fr/… en français, sans préfixe en anglais.
  function gameLanguage() {
    if (/^\/fr(\/|$)/.test(location.pathname)) return 'fr';
    return /^fr/i.test(document.documentElement.lang) ? 'fr' : 'en';
  }

  const contractVwapCache = {}; // clé "realmId:resourceId" → { map: qualité→vwap, fetchedAt }
  const CONTRACT_VWAP_MAX_AGE_MS = 10 * 60 * 1000; // au-delà de 10 min, on redemande un VWAP frais

  function ensureResourceKindByName(realmId, language) {
    return fetchResources(realmId, language).then((resources) => {
      const byName = {};
      resources.forEach((r) => {
        byName[r.name.trim().toLowerCase()] = r.id;
      });
      return byName;
    });
  }

  function parseContractAria(el) {
    const label = el.getAttribute('aria-label') || '';
    const match = label.match(CONTRACT_ARIA_REGEX);
    if (!match) return null;
    return {
      resourceName: match[1].trim(),
      quality: parseInt(match[3], 10),
      unitPrice: parseGameNumber(match[4], match[2].toLowerCase() === 'quality' ? 'en' : 'fr'),
    };
  }

  function findUnitPriceElement(row, unitPrice) {
    // On cherche l'élément dont le prix affiché correspond à la valeur du
    // prix unitaire déjà extraite de l'aria-label — plus fiable que de
    // chercher un caractère précis, qui peut être coupé entre deux noeuds
    // de texte selon la mise en page. On ne se limite plus aux éléments
    // sans enfants : certaines lignes ont une icône de tendance (flèche)
    // à côté du prix, ce qui en fait un élément non-feuille.
    const candidates = Array.from(row.querySelectorAll('*')).filter((el) => {
      const text = el.textContent.trim();
      return text.length > 0 && text.length < 40;
    });
    let best = null;
    candidates.forEach((el) => {
      const match = el.textContent.trim().match(/\$?\s*([\d\s]+[.,]\d+|\d+)/);
      if (!match) return;
      const normalized = match[1].replace(/\s/g, '').replace(',', '.');
      const num = parseFloat(normalized);
      if (isNaN(num) || Math.abs(num - unitPrice) >= 0.5) return;
      // Parmi les correspondances, on garde la plus spécifique (texte le
      // plus court) pour éviter d'accrocher un conteneur trop large.
      if (!best || el.textContent.trim().length < best.textContent.trim().length) best = el;
    });
    if (!best) {
      console.warn(
        `[FoxTool] Aucune correspondance de prix trouvée (attendu ${unitPrice}). Textes candidats :`,
        candidates.map((el) => el.textContent.trim()).filter((t) => t)
      );
    }
    return best;
  }

  const contractVwapFetchesInFlight = new Set(); // évite de relancer un fetch déjà en cours pour la même ressource

  function applyContractVwapBadges(byName) {
    const realmId = currentRealmId == null ? 0 : currentRealmId;
    const rows = document.querySelectorAll(CONTRACT_ROW_SELECTOR);

    // Regroupées par ressource : on ne vérifie/rafraîchit la fraîcheur du
    // cache qu'une fois par ressource, pas une fois par ligne.
    const rowsByCacheKey = new Map();
    rows.forEach((row) => {
      const parsed = parseContractAria(row);
      if (!parsed) return;
      const resourceId = byName[parsed.resourceName.toLowerCase()];
      if (resourceId == null) return; // nom non reconnu dans le cache, on ignore plutôt que de deviner
      const cacheKey = `${realmId}:${resourceId}`;
      if (!rowsByCacheKey.has(cacheKey)) rowsByCacheKey.set(cacheKey, { resourceId, group: [] });
      rowsByCacheKey.get(cacheKey).group.push({ row, parsed });
    });

    rowsByCacheKey.forEach(({ resourceId, group }, cacheKey) => {
      const applyToGroup = (vwapMap, fetchedAt) => {
        group.forEach(({ row, parsed }) => {
          // Déjà rendue avec ces mêmes données : on ne recrée pas le badge
          // à chaque tick de 2s, seulement quand le VWAP a vraiment changé.
          // Le libellé fait partie de la clé : le jeu réutilise parfois une
          // même ligne pour un autre contrat.
          const renderKey = `${fetchedAt}|${row.getAttribute('aria-label')}`;
          if (row.dataset.kcVwapKey === renderKey) return;
          row.dataset.kcVwapKey = renderKey;
          const existingBadge = row.querySelector('.kc-vwap-badge');
          if (existingBadge) existingBadge.remove();

          const vwap = vwapMap[parsed.quality];
          if (vwap == null || vwap <= 0) return;
          const diffPct = ((parsed.unitPrice - vwap) / vwap) * 100;
          if (Math.abs(diffPct) < VWAP_BADGE_THRESHOLD_PCT) return;
          const badge = document.createElement('a');
          badge.href = simcotoolsMarketUrl(realmId, resourceId);
          badge.target = '_blank';
          badge.rel = 'noopener noreferrer';
          badge.className = `kc-vwap-badge ${diffPct < 0 ? 'kc-vwap-cheap' : 'kc-vwap-expensive'}`;
          badge.textContent = `${diffPct < 0 ? '🟢' : '🔴'} ${diffPct > 0 ? '+' : ''}${diffPct.toFixed(0)}%`;
          badge.title = t('vwap.tooltipContract', { quality: parsed.quality, vwap: vwap.toFixed(3) });
          const anchor = findUnitPriceElement(row, parsed.unitPrice);
          if (anchor) {
            // Positionnement absolu calculé depuis la position réelle du prix
            // à l'écran : la ligne semble utiliser une mise en page grille/
            // flex qui replace tout enfant inséré à la fin, peu importe où on
            // l'insère dans le DOM. On contourne ça en superposant le badge
            // directement aux bonnes coordonnées plutôt que de compter sur
            // l'ordre normal du flux.
            const rowPosition = getComputedStyle(row).position;
            if (rowPosition === 'static') row.style.position = 'relative';
            badge.style.position = 'absolute';
            const anchorRect = anchor.getBoundingClientRect();
            const rowRect = row.getBoundingClientRect();
            badge.style.left = `${Math.round(anchorRect.right - rowRect.left + 6)}px`;
            badge.style.top = `${Math.round(anchorRect.top - rowRect.top + (anchorRect.height - 16) / 2)}px`;
            row.appendChild(badge);
          } else {
            row.appendChild(badge); // repli si le prix n'est pas retrouvé dans le DOM
          }
        });
      };

      const cached = contractVwapCache[cacheKey];
      const isFresh = cached && Date.now() - cached.fetchedAt < CONTRACT_VWAP_MAX_AGE_MS;
      if (isFresh) {
        applyToGroup(cached.map, cached.fetchedAt);
      } else if (!contractVwapFetchesInFlight.has(cacheKey) && canRetry(`vwap:${cacheKey}`)) {
        contractVwapFetchesInFlight.add(cacheKey);
        fetchVwapMap(realmId, resourceId)
          .then((vwapMap) => {
            const fetchedAt = Date.now();
            noteSuccess(`vwap:${cacheKey}`);
            contractVwapCache[cacheKey] = { map: vwapMap, fetchedAt };
            applyToGroup(vwapMap, fetchedAt);
          })
          .catch((err) => {
            noteFailure(`vwap:${cacheKey}`);
            console.error('[FoxTool] Échec du VWAP pour un contrat entrant :', err);
          })
          .finally(() => contractVwapFetchesInFlight.delete(cacheKey));
      }
    });
  }

  function checkIncomingContractsPage() {
    if (!location.pathname.includes('/warehouse/incoming-contracts/')) return;
    if (currentRealmId == null) return; // pas encore prêt : on retentera au prochain cycle
    if (!canRetry('resource-names')) return;
    if (!document.querySelector(CONTRACT_ROW_SELECTOR)) return;
    const language = document.querySelector('div[aria-label^="Contrat entrant"]') ? 'fr' : 'en';
    ensureResourceKindByName(currentRealmId, language)
      .then((byName) => {
        noteSuccess('resource-names');
        applyContractVwapBadges(byName);
      })
      .catch((err) => {
        noteFailure('resource-names');
        console.error('[FoxTool] Échec du chargement des noms de ressources :', err);
      });
  }

  // --- Ressources suivies : favoris, seuils de prix, événements ---
  const WATCH_KEY = 'kc_watch_v1';
  const TICKER_POLL_MS = 5 * 60 * 1000;
  const SLOW_POLL_MS = 30 * 60 * 1000;
  const PRICE_REARM_RATIO = 0.01; // un prix qui oscille autour du seuil n'alerte pas en boucle

  // { "<royaume>": { "<ressource>": { below, above, firedBelow, firedAbove, seenEvent } } }
  function sanitizeWatch(raw) {
    const clean = {};
    if (!raw || typeof raw !== 'object') return clean;
    const price = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
    Object.keys(raw).forEach((realm) => {
      if (!/^\d+$/.test(realm) || !raw[realm] || typeof raw[realm] !== 'object') return;
      clean[realm] = {};
      Object.keys(raw[realm]).forEach((kind) => {
        const item = raw[realm][kind];
        if (!/^\d+$/.test(kind) || !item || typeof item !== 'object') return;
        clean[realm][kind] = {
          below: price(item.below),
          above: price(item.above),
          firedBelow: item.firedBelow === true,
          firedAbove: item.firedAbove === true,
          seenEvent: typeof item.seenEvent === 'string' ? item.seenEvent : null,
        };
      });
    });
    return clean;
  }

  // Toujours relu depuis le stockage : un autre onglet a pu le modifier.
  function loadWatch() {
    return sanitizeWatch(parseJson(readDurable(WATCH_KEY), {}));
  }

  function getWatched(realmId) {
    return loadWatch()[realmId] || {};
  }

  function updateWatched(realmId, update) {
    const watch = loadWatch();
    watch[realmId] = watch[realmId] || {};
    update(watch[realmId]);
    writeDurable(WATCH_KEY, JSON.stringify(watch));
  }

  const PHASE_UNKNOWN_POLL_MS = 60 * 1000; // rien à afficher encore : on n'attend pas une demi-heure

  const NEW_WATCH_ITEM = { below: null, above: null, firedBelow: false, firedAbove: false, seenEvent: null };

  function toggleFavorite(kind) {
    updateWatched(currentRealmId, (items) => {
      if (items[kind]) delete items[kind];
      else items[kind] = { ...NEW_WATCH_ITEM };
    });
  }

  function setPriceThresholds(kind, below, above) {
    updateWatched(currentRealmId, (items) => {
      items[kind] = { ...NEW_WATCH_ITEM, ...items[kind], below, above, firedBelow: false, firedAbove: false };
    });
  }

  function checkPriceThresholds(ticker, names) {
    const alerts = [];
    updateWatched(currentRealmId, (items) => {
      ticker.forEach(({ kind, price }) => {
        const item = items[kind];
        if (!item || !(price > 0)) return;
        const name = names[kind] || `#${kind}`;
        const shown = `$${formatTickerPrice(price)}`;
        if (item.below != null) {
          if (price <= item.below && !item.firedBelow) {
            item.firedBelow = true;
            alerts.push([t('watch.alertBelow', { name, price: shown, limit: `$${formatTickerPrice(item.below)}` }), `kc-price-${kind}-below`]);
          } else if (price > item.below * (1 + PRICE_REARM_RATIO)) item.firedBelow = false;
        }
        if (item.above != null) {
          if (price >= item.above && !item.firedAbove) {
            item.firedAbove = true;
            alerts.push([t('watch.alertAbove', { name, price: shown, limit: `$${formatTickerPrice(item.above)}` }), `kc-price-${kind}-above`]);
          } else if (price < item.above * (1 - PRICE_REARM_RATIO)) item.firedAbove = false;
        }
      });
    });
    alerts.forEach(([body, tag]) => announce(body, tag));
  }

  function checkWatchedEvents(events, names) {
    const alerts = [];
    const now = Date.now();
    updateWatched(currentRealmId, (items) => {
      Object.keys(items).forEach((kind) => {
        const event = events.find((e) => String(e.kind) === kind && new Date(e.until).getTime() > now);
        const signature = event ? String(event.since) : '';
        // Première vérification après l'ajout du favori : on note l'existant sans alerter.
        if (event && items[kind].seenEvent != null && items[kind].seenEvent !== signature) {
          const modifier = `${event.speedModifier > 0 ? '+' : ''}${event.speedModifier}`;
          alerts.push([
            t('watch.alertEvent', { name: names[kind] || `#${kind}`, modifier, until: formatShortDate(event.until) }),
            `kc-event-${kind}`,
          ]);
        }
        items[kind].seenEvent = signature;
      });
    });
    alerts.forEach(([body, tag]) => announce(body, tag));
  }

  const PHASE_KEY = 'kc_phase_v1';

  function loadPhase(realmId) {
    const phase = parseJson(readDurable(PHASE_KEY), {})[realmId];
    return typeof phase === 'string' ? phase : null;
  }

  function phaseLabel(phase) {
    return getPhaseLabels()[phase.toLowerCase()] || phase;
  }

  function rememberPhase(realmId, phase) {
    if (!phase) return;
    const previous = loadPhase(realmId);
    if (previous !== phase) {
      writeDurable(PHASE_KEY, JSON.stringify({ ...parseJson(readDurable(PHASE_KEY), {}), [realmId]: phase }));
      if (previous && loadSettings().notifyPhase) {
        announce(t('phase.changed', { from: phaseLabel(previous), to: phaseLabel(phase) }), 'kc-phase');
      }
    }
    renderMenuPhase();
  }

  function renderMenuPhase() {
    const el = document.getElementById('kc-menu-phase');
    if (!el) return;
    const phase = currentRealmId == null ? null : loadPhase(currentRealmId);
    el.textContent = phase ? phaseLabel(phase) : '';
    el.className = phase ? `kc-phase-badge ${PHASE_CLASSES[phase.toLowerCase()] || 'kc-phase-normal'}` : '';
    el.title = phase ? t('phase.tooltip') : '';
    renderHome();
  }

  // Une fois par minute : ne demande que ce qui est utile, et rarement.
  function pollMarketWatch() {
    if (currentRealmId == null) return;
    const realmId = currentRealmId;
    const items = Object.values(getWatched(realmId));
    const fail = (what) => (err) => console.error(`[FoxTool] Échec du suivi (${what}) :`, err);
    if (items.some((i) => i.below != null || i.above != null) && claimPoll(`ticker:${realmId}`, TICKER_POLL_MS)) {
      Promise.all([fetchMarketTicker(realmId), fetchResourceNames(realmId)])
        .then(([ticker, names]) => checkPriceThresholds(ticker, names))
        .catch(fail('prix'));
    }
    if (items.length > 0 && loadSettings().notifyEvents && claimPoll(`events:${realmId}`, SLOW_POLL_MS)) {
      Promise.all([fetchMarketEvents(realmId), fetchResourceNames(realmId)])
        .then(([events, names]) => checkWatchedEvents(events, names))
        .catch(fail('événements'));
    }
    // Tant que la phase n'est pas connue, on réessaie vite : une réponse perdue
    // (page rechargée trop tôt, SimcoTools en panne) laissait le menu vide 30 min.
    const phaseKey = `phase:${realmId}`;
    const interval = loadPhase(realmId) ? SLOW_POLL_MS : PHASE_UNKNOWN_POLL_MS;
    if (canRetry(phaseKey) && claimPoll(phaseKey, interval)) {
      fetchRealmPhase(realmId)
        .then((phase) => {
          noteSuccess(phaseKey);
          rememberPhase(realmId, phase);
        })
        .catch((err) => {
          noteFailure(phaseKey);
          fail('phase')(err);
        });
    } else renderMenuPhase();
  }

  // --- Prix du marché (API native market-ticker + noms via SimcoTools) ---

  function fetchMarketTicker(realmId) {
    return fetchJson(`/api/v3/market-ticker/${realmId}/`);
  }

  function formatTickerPrice(price) {
    const decimals = price < 10 ? 3 : 2;
    return price.toLocaleString(localeTag(), { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  }

  const pricesState = { items: [], search: '', sort: 'name_asc', editing: null };

  function renderPricesList() {
    const body = document.getElementById('kc-prices-body');
    if (!body) return;
    const search = pricesState.search.trim().toLowerCase();
    let items = pricesState.items.filter((it) => it.name.toLowerCase().includes(search));

    const sorters = {
      name_asc: (a, b) => a.name.localeCompare(b.name),
      name_desc: (a, b) => b.name.localeCompare(a.name),
      price_desc: (a, b) => b.price - a.price,
      price_asc: (a, b) => a.price - b.price,
    };
    const watched = getWatched(currentRealmId);
    const sorter = sorters[pricesState.sort] || sorters.name_asc;
    items = items.slice().sort((a, b) => !!watched[b.kind] - !!watched[a.kind] || sorter(a, b)); // favoris en tête

    if (items.length === 0) {
      body.innerHTML = `<p id="kc-prices-empty" class="kc-empty">${t('prices.noMatch')}</p>`;
      return;
    }
    body.innerHTML = `
      <table class="kc-prices-table">
        <thead>
          <tr>
            <th></th>
            <th>${t('prices.colResource')}</th>
            <th>${t('prices.colPrice')}</th>
            <th></th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          ${items
            .map((it) => {
              const realmId = currentRealmId == null ? 0 : currentRealmId;
              const url = simcotoolsMarketUrl(realmId, it.kind);
              const watch = watched[it.kind];
              const hasAlert = !!watch && (watch.below != null || watch.above != null);
              return `
                <tr>
                  <td class="kc-price-star">
                    <button type="button" class="kc-icon-btn ${watch ? 'kc-on' : ''}" data-star="${it.kind}" aria-pressed="${!!watch}" title="${t('watch.favorite')}" aria-label="${t('watch.favorite')}">${watch ? '★' : '☆'}</button>
                  </td>
                  <td class="kc-price-resource">
                    <a href="${url}" target="_blank" rel="noopener noreferrer">${escapeHtml(it.name)}</a>
                  </td>
                  <td class="kc-price-value">
                    <button type="button" class="kc-link-btn" data-price="${it.price}" title="${t('calc.sendTitle')}">$${formatTickerPrice(it.price)}</button>
                  </td>
                  <td class="kc-price-trend ${it.isUp ? 'kc-positive' : 'kc-negative'}">${it.isUp ? '↗' : '↘'}</td>
                  <td class="kc-price-star">
                    <button type="button" class="kc-icon-btn ${hasAlert ? 'kc-on' : ''}" data-alert="${it.kind}" title="${t('watch.setAlert')}" aria-label="${t('watch.setAlert')}">🔔</button>
                  </td>
                </tr>
                ${pricesState.editing === it.kind ? renderAlertEditor(it.kind, watch) : ''}
              `;
            })
            .join('')}
        </tbody>
      </table>
    `;
  }

  function renderAlertEditor(kind, watch) {
    const value = (n) => (n == null ? '' : String(n).replace('.', currentLanguage === 'fr' ? ',' : '.'));
    return `
      <tr class="kc-alert-editor">
        <td colspan="5">
          <label>${t('watch.below')} <input type="text" inputmode="decimal" class="kc-field" id="kc-alert-below" value="${value(watch && watch.below)}" /></label>
          <label>${t('watch.above')} <input type="text" inputmode="decimal" class="kc-field" id="kc-alert-above" value="${value(watch && watch.above)}" /></label>
          <button type="button" class="kc-btn" data-save-alert="${kind}">${t('common.save')}</button>
        </td>
      </tr>
    `;
  }

  // Champ de saisie → nombre positif, ou null s'il est vide ou illisible.
  function parsePositive(text) {
    const n = parseGameNumber(text);
    return Number.isFinite(n) && n > 0 ? n : null;
  }

  function onPricesClick(e) {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.dataset.price) {
      sendToCalc(parseFloat(btn.dataset.price));
      return;
    }
    if (btn.dataset.star) {
      toggleFavorite(btn.dataset.star);
    } else if (btn.dataset.alert) {
      const kind = parseInt(btn.dataset.alert, 10);
      pricesState.editing = pricesState.editing === kind ? null : kind;
    } else if (btn.dataset.saveAlert) {
      const below = parsePositive(document.getElementById('kc-alert-below').value);
      const above = parsePositive(document.getElementById('kc-alert-above').value);
      setPriceThresholds(btn.dataset.saveAlert, below, above);
      pricesState.editing = null;
      if (below != null || above != null) askNotificationPermission();
    } else return;
    const scrollTop = document.getElementById('kc-prices-panel').scrollTop;
    renderPricesList();
    document.getElementById('kc-prices-panel').scrollTop = scrollTop;
    document.getElementById('kc-alert-below')?.focus();
  }

  let pricesRefreshInFlight = false;

  function refreshMarketPrices() {
    if (pricesRefreshInFlight) return Promise.resolve(); // un rafraîchissement est déjà en cours, on ignore ce nouveau clic
    const body = document.getElementById('kc-prices-body');
    if (body) body.innerHTML = `<p id="kc-prices-empty" class="kc-empty">${t('common.loading')}</p>`;
    if (currentRealmId == null) {
      if (body) body.innerHTML = `<p id="kc-prices-empty" class="kc-empty">${t('common.waitingGameData')}</p>`;
      return Promise.resolve();
    }
    pricesRefreshInFlight = true;
    return Promise.all([fetchMarketTicker(currentRealmId), fetchResourceNames(currentRealmId)])
      .then(([ticker, resourceNames]) => {
        pricesState.items = ticker.map((it) => ({
          kind: it.kind,
          name: resourceNames[it.kind] || t('prices.resourceFallback', { kind: it.kind }),
          price: it.price,
          isUp: it.is_up,
        }));
        renderPricesList();
      })
      .catch((err) => {
        console.error('[FoxTool] Échec du chargement des prix du marché :', err);
        if (body) body.innerHTML = `<p id="kc-prices-empty" class="kc-empty">${t('common.loadFailed')}</p>`;
      })
      .finally(() => {
        pricesRefreshInFlight = false;
      });
  }

  function createPricesPanel() {
    const panel = newPanel('kc-prices-panel');
    panel.innerHTML = `
      <span id="kc-prices-status" class="kc-panel-title">${t('prices.title')}</span>
      <p id="kc-prices-hint">${t('prices.hint')}</p>
      <div id="kc-prices-controls" class="kc-panel-controls">
        <input type="text" id="kc-prices-search" class="kc-field" placeholder="${t('prices.searchPlaceholder')}" />
        <select id="kc-prices-sort" class="kc-field">
          <option value="name_asc">${t('prices.sortNameAsc')}</option>
          <option value="name_desc">${t('prices.sortNameDesc')}</option>
          <option value="price_desc">${t('prices.sortPriceDesc')}</option>
          <option value="price_asc">${t('prices.sortPriceAsc')}</option>
        </select>
      </div>
      <div id="kc-prices-body">
        <p id="kc-prices-empty" class="kc-empty">${t('prices.openToLoad')}</p>
      </div>
      <div id="kc-prices-footer" class="kc-panel-footer">
        <button id="kc-prices-refresh" type="button" class="kc-btn">${t('common.refresh')}</button>
        <button id="kc-prices-close" type="button" class="kc-btn">${t('common.close')}</button>
      </div>
    `;
    document.body.appendChild(panel);

    panel.querySelector('#kc-prices-body').addEventListener('click', onPricesClick);
    panel.querySelector('#kc-prices-search').value = pricesState.search;
    panel.querySelector('#kc-prices-sort').value = pricesState.sort;
    panel.querySelector('#kc-prices-search').addEventListener('input', (e) => {
      pricesState.search = e.target.value;
      renderPricesList();
    });
    panel.querySelector('#kc-prices-sort').addEventListener('change', (e) => {
      pricesState.sort = e.target.value;
      renderPricesList();
    });
    panel.querySelector('#kc-prices-refresh').addEventListener('click', () => refreshMarketPrices());
    panel.querySelector('#kc-prices-close').addEventListener('click', dismissPanels);
  }

  // --- Accueil : l'essentiel des autres outils au même endroit ---

  const HOME_PRICES_MAX_AGE_MS = 60 * 1000;
  const HOME_MAX_PRICES = 5;
  const HOME_MAX_REMINDERS = 3;
  const homeState = { realmId: null, language: null, at: 0, items: null, failed: false, loading: false, html: '' };

  function homePricesHtml() {
    const watched = getWatched(currentRealmId);
    const kinds = Object.keys(watched);
    if (kinds.length === 0) return `<button type="button" class="kc-home-row" data-go="prices"><span class="kc-home-name">${t('home.addFavorites')}</span></button>`;
    const isCurrent = homeState.items && homeState.realmId === currentRealmId && homeState.language === currentLanguage;
    if (!isCurrent) return `<p class="kc-empty">${t(homeState.failed ? 'common.loadFailed' : 'common.loading')}</p>`;
    const items = homeState.items.filter((it) => watched[it.kind]).sort((a, b) => a.name.localeCompare(b.name));
    const rows = items.slice(0, HOME_MAX_PRICES).map(
      (it) => `
        <button type="button" class="kc-home-row" data-go="prices">
          <span class="kc-home-name">${escapeHtml(it.name)}</span>
          <span class="kc-home-value">$${formatTickerPrice(it.price)}</span>
          <span class="kc-price-trend ${it.isUp ? 'kc-positive' : 'kc-negative'}">${it.isUp ? '↗' : '↘'}</span>
        </button>`
    );
    const hidden = items.length - rows.length;
    if (hidden > 0) rows.push(`<button type="button" class="kc-home-row" data-go="prices"><span class="kc-home-name">${t('home.morePrices', { count: hidden })}</span></button>`);
    return rows.join('');
  }

  function formatReminder(time) {
    const date = new Date(time);
    const hour = date.toLocaleTimeString(localeTag(), { hour: '2-digit', minute: '2-digit' });
    if (date.toDateString() === new Date(Date.now()).toDateString()) return hour;
    return `${date.toLocaleDateString(localeTag(), { day: 'numeric', month: 'short' })} ${hour}`;
  }

  function homeHtml() {
    const phase = currentRealmId == null ? null : loadPhase(currentRealmId);
    const next = currentRealmId == null ? null : nextBuilding();
    const waitText = next && next.next ? `${next.next.name}, ${next.wait}` : '';
    const readyCount = next ? next.ready.length : 0;
    const readyText = readyCount > 0 ? t(readyCount > 1 ? 'next.readyMany' : 'next.readyOne', { count: readyCount, name: next.ready[0].name }) : '';
    const reminders = notesState.tabs
      .filter((tab) => tab.reminder)
      .sort((a, b) => a.reminder - b.reminder)
      .slice(0, HOME_MAX_REMINDERS);
    return `
      <div id="kc-home-tiles">
        <button type="button" class="kc-home-tile" data-go="stats">
          <span>${t('home.phase')}</span><strong>${phase ? escapeHtml(phaseLabel(phase)) : '—'}</strong>
        </button>
        <button type="button" class="kc-home-tile${readyText ? ' kc-ready' : ''}" data-go="buildings">
          <span>${t('home.next')}</span><strong>${escapeHtml(readyText || waitText || '—')}</strong>
          ${readyText && waitText ? `<span>${escapeHtml(waitText)}</span>` : ''}
          ${next ? '' : `<span>${t('home.openMap')}</span>`}
        </button>
      </div>
      <h3>${t('home.prices')}</h3>
      ${currentRealmId == null ? `<p class="kc-empty">${t('common.waitingGameData')}</p>` : homePricesHtml()}
      ${reminders.length > 0 ? `<h3>${t('home.reminders')}</h3>` : ''}
      ${reminders
        .map(
          (tab) => `
        <button type="button" class="kc-home-row" data-note="${escapeHtml(tab.id)}">
          <span class="kc-home-name">${escapeHtml(tab.text.trim().split('\n')[0] || tab.name)}</span>
          <span class="kc-home-value">${formatReminder(tab.reminder)}</span>
        </button>`
        )
        .join('')}
    `;
  }

  function renderHome() {
    const body = document.getElementById('kc-home-body');
    if (!body || !document.getElementById('kc-home-panel').classList.contains('kc-open')) return;
    const html = homeHtml();
    if (html === homeState.html && body.childElementCount > 0) return; // rien de neuf : on ne touche pas au bouton en cours d'utilisation
    homeState.html = html;
    body.innerHTML = html;
  }

  function refreshHome() {
    renderHome();
    if (currentRealmId == null || homeState.loading || Object.keys(getWatched(currentRealmId)).length === 0) return;
    const realmId = currentRealmId;
    const language = currentLanguage;
    if (homeState.items && homeState.realmId === realmId && homeState.language === language && Date.now() - homeState.at < HOME_PRICES_MAX_AGE_MS) return;
    homeState.loading = true;
    homeState.failed = false;
    Promise.all([fetchMarketTicker(realmId), fetchResourceNames(realmId)])
      .then(([ticker, names]) => {
        const items = ticker.map((it) => ({ kind: it.kind, name: names[it.kind] || t('prices.resourceFallback', { kind: it.kind }), price: it.price, isUp: it.is_up }));
        Object.assign(homeState, { items, realmId, language, at: Date.now() });
      })
      .catch((err) => {
        console.error("[FoxTool] Échec du chargement des prix de l'Accueil :", err);
        homeState.failed = true;
      })
      .finally(() => {
        homeState.loading = false;
        renderHome();
      });
  }

  function onHomeClick(e) {
    const target = e.target.closest('[data-go], [data-note]');
    if (!target) return;
    if (target.dataset.note) {
      if (!openPanel('kc-notes-panel')) return;
      flushNotesSave();
      if (notesState.tabs.some((tab) => tab.id === target.dataset.note)) notesState.active = target.dataset.note;
      saveNotesState();
      renderNotesPanel();
    } else if (target.dataset.go === 'prices') {
      if (openPanel('kc-prices-panel')) refreshMarketPrices();
    } else if (target.dataset.go === 'buildings') {
      if (openPanel('kc-buildings-panel')) refreshBuildingsPanel();
    } else if (openPanel('kc-realmstats-panel')) refreshRealmStats();
  }

  function createHomePanel() {
    const panel = newPanel('kc-home-panel');
    panel.innerHTML = `
      <span id="kc-home-status" class="kc-panel-title">${t('menu.home')}</span>
      <div id="kc-home-body"></div>
    `;
    document.body.appendChild(panel);
    panel.querySelector('#kc-home-body').addEventListener('click', onHomeClick);
  }

  // --- Marge de vente : Bourse ou contrat ---
  //
  // Règles du jeu : la Bourse prélève des frais sur la vente et consomme le
  // transport entier ; un contrat n'a pas de frais et demande moitié moins de
  // transport. Le taux de frais peut changer : il reste modifiable.
  const marginState = { resources: [], ticker: {}, kind: null, stock: null, token: 0 };

  function computeMargin({ cost, quantity, price, contractPrice, feePct, transportUnits, transportPrice }) {
    const transport = transportUnits * transportPrice;
    const net = (revenue, expenses) => {
      const perUnit = revenue - expenses - cost;
      return { perUnit, total: perUnit * quantity, pct: cost > 0 ? (perUnit / cost) * 100 : null };
    };
    return {
      exchange: net(price * (1 - feePct / 100), transport),
      contract: net(contractPrice, transport / 2),
      breakEven: (cost + transport) / (1 - feePct / 100),
      breakEvenContract: cost + transport / 2,
    };
  }

  // Fiche produit de l'entrepôt : tout est lu dans le texte affiché
  // (« 46 502 unités », « $162,424 Coût d'approvisionnement », puis une ligne
  // par qualité). Ce qui n'est pas trouvé reste à saisir à la main.
  function readWarehousePage() {
    if (!/\/warehouse\/[^/]+\/?$/.test(location.pathname) || /incoming-contracts/.test(location.pathname)) return null;
    const page = document.getElementById('page') || document.getElementById('root');
    if (!page) return null;
    const text = page.innerText ?? page.textContent;
    const language = /co[uû]t d.approvisionnement/i.test(text) ? 'fr' : gameLanguage();
    const number = (match) => (match ? parseGameNumber(match[1], language) : null);
    const cost = number(text.match(/\$\s*(\d[\d\s.,]*?)\s*(?:co[uû]t d.approvisionnement|sourcing cost|cost of sourcing)/i));
    const quantity = number(text.match(/(\d[\d\s.,]*?)\s*(?:unités|units)/i));
    if (cost == null && quantity == null) return null;
    const qualities = {};
    // « 28 690  10 ★  $159,446 (100,00%) » : quantité, qualité, coût
    for (const m of text.matchAll(/(?:^|\n)\s*(\d(?:[\d.,]|[^\S\n])*?)\s+(\d{1,2})\s*★?\s*\$\s*(\d[\d\s.,]*?)\s*\(\s*\d/g)) {
      qualities[parseInt(m[2], 10)] = { quantity: parseGameNumber(m[1], language), cost: parseGameNumber(m[3], language) };
    }
    const lines = new Set(text.split('\n').map((line) => line.trim().toLowerCase()));
    return { cost, quantity, qualities, lines, language };
  }

  const MARGIN_FIELDS = ['cost', 'quantity', 'price', 'contract', 'fee', 'transport', 'transport-price'];
  const marginField = (name) => document.getElementById(`kc-margin-${name}`);

  function setMarginField(name, value) {
    const field = marginField(name);
    if (!field) return;
    const text = value == null || !Number.isFinite(value) ? '' : String(Number(value.toFixed(3)));
    field.value = currentLanguage === 'fr' ? text.replace('.', ',') : text;
  }

  function readMarginField(name) {
    const value = parseGameNumber(marginField(name).value);
    return Number.isFinite(value) && value >= 0 ? value : 0;
  }

  function renderMarginResult() {
    const result = document.getElementById('kc-margin-result');
    if (!result) return;
    const price = readMarginField('price');
    if (!price || !readMarginField('cost')) {
      result.innerHTML = `<p class="kc-options-hint">${t('margin.fillIn')}</p>`;
      return;
    }
    const feePct = Math.min(50, readMarginField('fee'));
    const margin = computeMargin({
      cost: readMarginField('cost'),
      quantity: readMarginField('quantity') || 1,
      price,
      contractPrice: marginField('contract').value.trim() ? readMarginField('contract') : price,
      feePct,
      transportUnits: readMarginField('transport'),
      transportPrice: readMarginField('transport-price'),
    });
    const money = (n, digits) =>
      `${n < 0 ? '−' : ''}$${Math.abs(n).toLocaleString(localeTag(), { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
    const best = margin.exchange.perUnit >= margin.contract.perUnit ? 'exchange' : 'contract';
    const row = (key, m) => `
      <tr class="${best === key ? 'kc-best' : ''}">
        <td>${t(`margin.${key}`)}</td>
        <td class="${m.perUnit >= 0 ? 'kc-positive' : 'kc-negative'}">${money(m.perUnit, 3)}</td>
        <td class="${m.perUnit >= 0 ? 'kc-positive' : 'kc-negative'}">${m.pct == null ? '—' : `${m.pct.toLocaleString(localeTag(), { maximumFractionDigits: 1 })} %`}</td>
        <td class="${m.perUnit >= 0 ? 'kc-positive' : 'kc-negative'}">${money(m.total, 0)}</td>
      </tr>
    `;
    result.innerHTML = `
      <table class="kc-prices-table">
        <thead><tr><th></th><th>${t('margin.perUnit')}</th><th>%</th><th>${t('margin.total')}</th></tr></thead>
        <tbody>${row('exchange', margin.exchange)}${row('contract', margin.contract)}</tbody>
      </table>
      <p class="kc-options-hint">${t('margin.breakEven', { exchange: money(margin.breakEven, 3), contract: money(margin.breakEvenContract, 3) })}</p>
    `;
  }

  // Prix proposé : moyenne du marché (VWAP) pour cette qualité, sinon prix le
  // plus bas toutes qualités confondues. Le joueur garde la main dessus.
  function suggestMarginPrice() {
    const { kind } = marginState;
    const hint = document.getElementById('kc-margin-price-hint');
    if (kind == null || !hint) return;
    const quality = parseInt(marginField('quality').value, 10);
    const lowest = marginState.ticker[kind];
    const token = ++marginState.token;
    fetchVwapMap(currentRealmId, kind)
      .catch(() => ({}))
      .then((vwaps) => {
        if (token !== marginState.token || !document.getElementById('kc-margin-price-hint')) return;
        const vwap = vwaps[quality];
        setMarginField('price', vwap ?? lowest ?? null);
        hint.textContent = t('margin.priceHint', {
          quality,
          vwap: vwap ? `$${formatTickerPrice(vwap)}` : '—',
          lowest: lowest ? `$${formatTickerPrice(lowest)}` : '—',
        });
        renderMarginResult();
      });
  }

  function applyMarginStock() {
    const { stock } = marginState;
    if (!stock) return;
    const row = stock.qualities[parseInt(marginField('quality').value, 10)];
    setMarginField('cost', row ? row.cost : stock.cost);
    setMarginField('quantity', row ? row.quantity : stock.quantity);
  }

  function selectMarginResource(kind) {
    marginState.kind = kind;
    const resource = marginState.resources.find((r) => r.id === kind);
    if (resource) setMarginField('transport', resource.transportation);
    suggestMarginPrice();
  }

  function refreshMarginPanel() {
    const status = document.getElementById('kc-margin-page');
    if (!status) return;
    if (currentRealmId == null) {
      status.textContent = t('common.waitingGameData');
      return;
    }
    const realmId = currentRealmId;
    const stock = readWarehousePage();
    status.textContent = t('common.loading');
    Promise.all([fetchResources(realmId), fetchMarketTicker(realmId), stock ? fetchResources(realmId, stock.language) : null])
      .then(([resources, ticker, pageResources]) => {
        const select = marginField('resource');
        if (!select) return;
        marginState.ticker = Object.fromEntries(ticker.map((it) => [it.kind, it.price]));
        marginState.resources = resources.filter((r) => marginState.ticker[r.id] != null).sort((a, b) => a.name.localeCompare(b.name));
        select.innerHTML =
          `<option value="">${t('margin.choose')}</option>` +
          marginState.resources.map((r) => `<option value="${Number(r.id)}">${escapeHtml(r.name)}</option>`).join('');

        const transport = resources.find((r) => /^transport$/i.test(r.name));
        setMarginField('transport-price', transport ? marginState.ticker[transport.id] ?? null : null);

        const onPage = stock && pageResources.find((r) => stock.lines.has(r.name.trim().toLowerCase()));
        marginState.stock = onPage ? stock : null;
        if (onPage) {
          marginState.kind = onPage.id;
          const [firstQuality] = Object.keys(stock.qualities).sort((a, b) => stock.qualities[b].quantity - stock.qualities[a].quantity);
          marginField('quality').value = firstQuality ?? '0';
          applyMarginStock();
        }
        status.textContent = onPage ? t('margin.pageRead') : t('margin.pageHint');
        if (marginState.kind != null) {
          select.value = String(marginState.kind);
          selectMarginResource(marginState.kind);
        }
        renderMarginResult();
      })
      .catch((err) => {
        console.error('[FoxTool] Échec du chargement du calculateur de marge :', err);
        if (document.getElementById('kc-margin-page')) status.textContent = t('common.loadFailed');
      });
  }

  function createMarginPanel() {
    const panel = newPanel('kc-margin-panel');
    const input = (name) => `
      <label class="kc-margin-row">
        <span>${t(`margin.field.${name}`)}</span>
        <input type="text" inputmode="decimal" id="kc-margin-${name}" class="kc-field" autocomplete="off" />
      </label>
    `;
    panel.innerHTML = `
      <span id="kc-margin-status" class="kc-panel-title">${t('margin.title')}</span>
      <div id="kc-margin-body">
        <p id="kc-margin-page" class="kc-options-hint" role="status"></p>
        <label class="kc-margin-row">
          <span>${t('margin.field.resource')}</span>
          <select id="kc-margin-resource" class="kc-field"></select>
        </label>
        <label class="kc-margin-row">
          <span>${t('margin.field.quality')}</span>
          <select id="kc-margin-quality" class="kc-field">
            ${Array.from({ length: 13 }, (_, q) => `<option value="${q}">Q${q}</option>`).join('')}
          </select>
        </label>
        ${input('cost')}${input('quantity')}${input('price')}
        <p id="kc-margin-price-hint" class="kc-options-hint"></p>
        ${MARGIN_FIELDS.slice(3).map(input).join('')}
        <div id="kc-margin-result" role="status"></div>
      </div>
      <div id="kc-margin-footer" class="kc-panel-footer">
        <button id="kc-margin-refresh" type="button" class="kc-btn">${t('common.refresh')}</button>
        <button id="kc-margin-close" type="button" class="kc-btn">${t('common.close')}</button>
      </div>
    `;
    document.body.appendChild(panel);
    marginField('contract').placeholder = t('margin.samePrice');
    setMarginField('fee', loadSettings().marketFeePct);

    marginField('resource').addEventListener('change', (e) => {
      marginState.stock = null; // autre produit que celui de la page
      if (e.target.value) selectMarginResource(parseInt(e.target.value, 10));
    });
    marginField('quality').addEventListener('change', () => {
      applyMarginStock();
      suggestMarginPrice();
    });
    panel.addEventListener('input', (e) => {
      if (!e.target.matches('input')) return;
      if (e.target.id === 'kc-margin-price') marginState.token += 1; // une suggestion en route n'écrase pas la saisie
      if (e.target.id === 'kc-margin-fee') saveSettingsSoon({ marketFeePct: Math.min(50, readMarginField('fee')) });
      renderMarginResult();
    });
    panel.querySelector('#kc-margin-refresh').addEventListener('click', refreshMarginPanel);
    panel.querySelector('#kc-margin-close').addEventListener('click', dismissPanels);
    renderMarginResult();
  }

  // --- Estimation instantanée basée sur les bâtiments actifs (DOM) ---
  //
  // Règle du jeu (documentée par la communauté, pas déduite de code tiers) :
  // - bâtiment de production/vente actif : 12 XP/h (repéré par sa note
  //   qualité à virgule, ex. "10,0", à côté de sa minuterie "Xh Ym")
  // - bâtiment en construction/amélioration : ~36,5 XP/h (minuterie
  //   "Xh Ym" mais sans note qualité)
  // - bâtiment récréatif (lac, château, parc) : 40 XP/h × son niveau,
  //   repéré par son format de minuterie en JOURS ("Xj Yh", cycle
  //   d'entretien de 7 jours) — le niveau n'étant affiché nulle part sur
  //   la carte, on le demande une fois à l'utilisateur et on le mémorise.
  const ACTIVE_BUILDING_XP_PER_HOUR = 12;
  const CONSTRUCTION_XP_PER_HOUR = 36.5;
  const RECREATIONAL_XP_PER_HOUR_PER_LEVEL = 40;
  const RECREATIONAL_LEVELS_KEY = 'kc_recreational_levels_v1';

  const RECREATIONAL_LEVEL_MAX = 1000;

  function sanitizeRecreationalLevels(raw) {
    const clean = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return clean;
    Object.keys(raw).forEach((id) => {
      const level = parseInt(raw[id], 10);
      if (level >= 1 && level <= RECREATIONAL_LEVEL_MAX) clean[id] = level;
    });
    return clean;
  }

  // Clé = URL du bâtiment (id stable), pas sa position dans la liste.
  function loadRecreationalLevels() {
    return sanitizeRecreationalLevels(parseJson(readDurable(RECREATIONAL_LEVELS_KEY), {}));
  }

  function saveRecreationalLevel(id, level) {
    writeDurable(RECREATIONAL_LEVELS_KEY, JSON.stringify({ ...loadRecreationalLevels(), [id]: level }));
  }

  // --- Lecture partagée des bâtiments de la carte (dashboard + notifs) ---
  //
  // Chaque bâtiment porte un aria-label "Nom: Statut, Xh, Ymin", quel que soit
  // le type de commerce : "R1: Ouvert, 2h, 53min", "R7: Amélioration, 7h,
  // 16min", "Temple: Entretien, 118h, 54min". On ne se base que là-dessus.
  // Jours, heures et minutes sont tous facultatifs ("45min", "3h", "2j, 4h").
  function parseRemainingMs(text) {
    const read = (regex) => {
      const match = text.match(regex);
      return match ? parseInt(match[1], 10) : null;
    };
    const days = read(/(\d+)\s*(?:j|d)(?![a-zà-ÿ])/i);
    const hours = read(/(\d+)\s*h(?![a-zà-ÿ])/i);
    const minutes = read(/(\d+)\s*min/i);
    if (days == null && hours == null && minutes == null) return null;
    return ((days || 0) * 1440 + (hours || 0) * 60 + (minutes || 0)) * 60_000;
  }

  function parseBuildingAriaLabel(label) {
    if (!label) return null;
    // Statut et minuterie sont lus après le ":" seulement, pour qu'un bâtiment
    // baptisé "Café ouvert 24h" ne fausse pas la lecture.
    const separator = label.indexOf(':');
    const name = separator > 0 ? label.slice(0, separator).trim() : '';
    const details = separator > 0 ? label.slice(separator + 1) : label;
    let status = null;
    if (/entretien|maintenance/i.test(details)) status = 'recreational';
    else if (/am[ée]lioration|upgrad|construct/i.test(details)) status = 'construction';
    else if (/ouvert|\bopen\b/i.test(details)) status = 'active';
    return { name, status, remainingMs: status ? parseRemainingMs(details) : null };
  }

  // Vue d'ensemble de tous les bâtiments visibles sur la carte — utilisée
  // par le panneau "Bâtiments" et par les notifications de fin de
  // construction/production. Retourne null si on n'est pas sur la carte.
  const BUILDING_SELECTOR = '[class*="test-building"]';

  function computeBuildingOverview() {
    const containers = Array.from(document.querySelectorAll(BUILDING_SELECTOR));
    if (containers.length === 0) return null;
    const buildings = [];
    containers.forEach((container) => {
      const labeledEl = container.querySelector('[aria-label]');
      const parsed = parseBuildingAriaLabel(labeledEl ? labeledEl.getAttribute('aria-label') : null);
      // Libellé absent ou non reconnu : bâtiment ignoré plutôt que deviné.
      if (!parsed || !parsed.status) return;
      buildings.push({
        id: container.getAttribute('href') || null,
        name: parsed.name || '—',
        status: parsed.status,
        remainingMs: parsed.remainingMs,
      });
    });
    return buildings;
  }

  function computeInstantXpRate() {
    const buildings = computeBuildingOverview();
    if (!buildings) return null; // pas sur la carte, ou rien détecté
    const activeCount = buildings.filter((b) => b.status === 'active').length;
    const constructionCount = buildings.filter((b) => b.status === 'construction').length;
    const recreationalBuildings = buildings
      .filter((b) => b.status === 'recreational')
      .map((b, i) => ({
        id: b.id || `sans-id-${i + 1}`,
        name: b.name === '—' ? t('xp.recreationalFallback', { index: i + 1 }) : b.name,
      }));
    const levels = loadRecreationalLevels();
    // niveau 1 par défaut tant que non renseigné
    const recreationalLevelSum = recreationalBuildings.reduce((sum, b) => sum + (levels[b.id] || 1), 0);
    return {
      activeCount,
      constructionCount,
      recreationalCount: recreationalBuildings.length,
      recreationalBuildings,
      xpPerHour:
        activeCount * ACTIVE_BUILDING_XP_PER_HOUR +
        constructionCount * CONSTRUCTION_XP_PER_HOUR +
        recreationalLevelSum * RECREATIONAL_XP_PER_HOUR_PER_LEVEL,
    };
  }

  // --- Notifications navigateur : construction/production terminée ---
  //
  // Principe : à chaque lecture de la carte, on mémorise l'heure de fin
  // estimée de chaque bâtiment. Dès que cette heure est atteinte, on notifie
  // une seule fois — même si la carte n'est plus affichée, ou si le navigateur
  // a ralenti l'onglet et qu'on a manqué la dernière minute. Aucun appel au
  // serveur : on ne lit que ce qui est déjà affiché.
  const BUILDING_NOTIFY_KEY = 'kc_building_notify_v1';
  const BUILDING_NOTIFY_THRESHOLD_MS = 60_000;
  const BUILDING_NEW_CYCLE_MS = 2 * 60 * 1000; // une fin repoussée d'autant = nouveau cycle
  const BUILDING_NOTIFY_LATE_MS = 60 * 60 * 1000; // fini depuis plus longtemps (page fermée) : on n'alerte plus

  function loadBuildingNotifyState() {
    return parseJson(readLocal(BUILDING_NOTIFY_KEY), {});
  }

  function saveBuildingNotifyState(state) {
    writeLocal(BUILDING_NOTIFY_KEY, JSON.stringify(state));
  }

  function notifyBuildingFinished(building) {
    const key = building.status === 'construction' ? 'notif.constructionDone' : 'notif.productionReady';
    announce(t(key, { name: building.name }), `kc-building-${building.id || building.name}`);
  }

  // buildings vaut null quand la carte n'est pas affichée.
  function checkBuildingNotifications(buildings) {
    const now = Date.now();
    const state = loadBuildingNotifyState();

    // 1. Cycles arrivés à terme depuis le dernier passage
    Object.keys(state).forEach((id) => {
      const entry = state[id];
      if (!entry.notified && entry.finishAt - now <= BUILDING_NOTIFY_THRESHOLD_MS) {
        if (entry.name && now - entry.finishAt <= BUILDING_NOTIFY_LATE_MS) {
          notifyBuildingFinished({ id, name: entry.name, status: entry.status });
        }
        entry.notified = true;
      }
      if (now - entry.finishAt > BUILDING_NOTIFY_LATE_MS) delete state[id];
    });

    // 2. Bâtiment arrêté bien avant l'heure prévue (production annulée,
    //    bâtiment démoli) : plus rien à annoncer
    if (buildings) {
      const seen = new Set(buildings.map((b) => b.id));
      Object.keys(state).forEach((id) => {
        if (!seen.has(id) && state[id].finishAt - now > BUILDING_NEW_CYCLE_MS) delete state[id];
      });
    }

    // 3. Mise à jour avec ce que montre la carte
    (buildings || []).forEach((b) => {
      if (!b.id || b.status === 'recreational') return; // cycle de 7 jours : pas d'alerte
      if (b.remainingMs == null) return;
      const entry = state[b.id];
      const finishAt = now + b.remainingMs;
      const isNewCycle = !entry || entry.status !== b.status || finishAt > entry.finishAt + BUILDING_NEW_CYCLE_MS;
      state[b.id] = { finishAt, status: b.status, name: b.name, notified: isNewCycle ? false : entry.notified };
      if (!state[b.id].notified && b.remainingMs <= BUILDING_NOTIFY_THRESHOLD_MS) {
        notifyBuildingFinished(b);
        state[b.id].notified = true;
      }
    });
    saveBuildingNotifyState(state);
  }

  // --- Prochain bâtiment libre ---
  //
  // On retient l'heure de fin de chaque bâtiment vu sur la carte : le compteur
  // continue donc sur les autres pages, sans rien demander au jeu.
  const TRACKED_KEY = 'kc_tracked_buildings_v1';
  const TRACKED_READY_MAX_MS = 12 * 60 * 60 * 1000;
  const NEXT_POS_KEY = 'kc_next_pos_v1';
  const TITLE_PREFIX_REGEX = /^⏱ [^|]* \| /;

  function loadTracked() {
    const tracked = parseJson(readLocal(TRACKED_KEY), {})[currentRealmId];
    return Array.isArray(tracked) ? tracked : [];
  }

  function trackBuildings(overview) {
    if (currentRealmId == null) return;
    const now = Date.now();
    const seen = new Set(overview.map((b) => b.id));
    const running = overview
      .filter((b) => b.id && b.status !== 'recreational' && b.remainingMs != null)
      .map((b) => ({ id: b.id, name: b.name, finishAt: now + b.remainingMs }));
    // Terminé et pas encore relancé : il n'a plus de minuterie, mais reste « prêt »
    const ready = loadTracked().filter((b) => !seen.has(b.id) && b.finishAt <= now && now - b.finishAt < TRACKED_READY_MAX_MS);
    const all = parseJson(readLocal(TRACKED_KEY), {});
    all[currentRealmId] = [...running, ...ready];
    writeLocal(TRACKED_KEY, JSON.stringify(all));
  }

  // « 12m », ou null si rien n'est suivi. ready = bâtiments déjà terminés.
  function nextBuilding() {
    const now = Date.now();
    const tracked = loadTracked().filter((b) => now - b.finishAt < TRACKED_READY_MAX_MS);
    const next = tracked.filter((b) => b.finishAt > now).sort((a, b) => a.finishAt - b.finishAt)[0] || null;
    const ready = tracked.filter((b) => b.finishAt <= now);
    if (!next && ready.length === 0) return null;
    return { next, ready, wait: next ? formatMinutes(Math.max(1, Math.ceil((next.finishAt - now) / 60000))) : '' };
  }

  function renderNextBuilding() {
    renderMenuReady();
    renderHome();
    const mode = loadSettings().nextBuildingDisplay;
    const info = currentRealmId == null ? null : nextBuilding();
    const readyText = info && info.ready.length > 0 ? t(info.ready.length > 1 ? 'next.readyMany' : 'next.readyOne', { count: info.ready.length, name: info.ready[0].name }) : '';
    const waitText = info && info.next ? `${info.next.name} ${info.wait}` : '';

    const baseTitle = document.title.replace(TITLE_PREFIX_REGEX, '');
    const titleText = info && (mode === 'title' || mode === 'both') ? info.wait || t('next.ready') : '';
    const title = titleText ? `⏱ ${titleText} | ${baseTitle}` : baseTitle;
    if (title !== document.title) document.title = title;

    const showPill = !!info && (mode === 'pill' || mode === 'both');
    let pill = document.getElementById('kc-next');
    if (!showPill) {
      pill?.remove();
      return;
    }
    if (!pill) pill = createNextPill();
    pill.textContent = [readyText && `✓ ${readyText}`, waitText && `⏱ ${waitText}`].filter(Boolean).join('  ·  ');
    pill.classList.toggle('kc-ready', !!readyText);
  }

  function createNextPill() {
    const pill = document.createElement('button');
    pill.id = 'kc-next';
    pill.type = 'button';
    pill.title = t('next.tooltip');
    document.body.appendChild(pill);
    const place = (x, y) => {
      pill.style.left = `${Math.min(Math.max(0, x), Math.max(0, window.innerWidth - pill.offsetWidth))}px`;
      pill.style.top = `${Math.min(Math.max(0, y), Math.max(0, window.innerHeight - 30))}px`;
      pill.style.right = 'auto';
    };
    const saved = parseJson(readDurable(NEXT_POS_KEY), null);
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) place(saved.x, saved.y);

    // Glisser déplace, simple clic ouvre le panneau Bâtiments
    let drag = null;
    let moved = false;
    pill.addEventListener('pointerdown', (e) => {
      const rect = pill.getBoundingClientRect();
      drag = { dx: e.clientX - rect.left, dy: e.clientY - rect.top, x: e.clientX, y: e.clientY };
      moved = false;
      if (pill.setPointerCapture) pill.setPointerCapture(e.pointerId);
    });
    pill.addEventListener('pointermove', (e) => {
      if (!drag) return;
      if (!moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
      moved = true;
      place(e.clientX - drag.dx, e.clientY - drag.dy);
    });
    const end = () => {
      if (drag && moved) writeDurable(NEXT_POS_KEY, JSON.stringify({ x: parseFloat(pill.style.left), y: parseFloat(pill.style.top) }));
      drag = null;
    };
    pill.addEventListener('pointerup', end);
    pill.addEventListener('pointercancel', end);
    pill.addEventListener('click', (e) => {
      e.stopPropagation();
      if (moved) return;
      if (openPanel('kc-buildings-panel')) refreshBuildingsPanel();
    });
    return pill;
  }

  const LAST_INSTANT_ESTIMATE_KEY = 'kc_last_instant_estimate_v1';
  const LAST_INSTANT_ESTIMATE_MAX_AGE_MS = 3 * 60 * 60 * 1000; // au-delà de 3h, trop périmé pour être affiché

  function saveLastInstantEstimate(instant) {
    writeLocal(LAST_INSTANT_ESTIMATE_KEY, JSON.stringify({ ...instant, at: Date.now() }));
  }

  function loadLastInstantEstimate() {
    const parsed = parseJson(readLocal(LAST_INSTANT_ESTIMATE_KEY), null);
    if (!parsed || !(Date.now() - parsed.at <= LAST_INSTANT_ESTIMATE_MAX_AGE_MS)) return null;
    return parsed;
  }

  let xpRefreshInFlight = false;

  let lastLevelInfo = null;
  let lastAuthDataAt = 0;
  let authRetryDelay = 0;
  const AUTH_DATA_MIN_INTERVAL_MS = 60 * 1000; // rouvrir le panneau en boucle ne re-sollicite pas le jeu
  const AUTH_RETRY_MIN_MS = 5 * 1000;

  // Meilleure estimation disponible : carte affichée, sinon dernière carte
  // vue, sinon vitesse mesurée entre deux relevés d'XP.
  function renderXpFromLastData() {
    if (!lastLevelInfo) return;
    const samples = loadXpSamples();
    renderXpSparkline(samples);
    const instant = computeInstantXpRate();
    if (instant) {
      saveLastInstantEstimate(instant);
      renderXpPanel(lastLevelInfo, { ...instant, source: 'instant' });
      return;
    }
    const cached = loadLastInstantEstimate();
    if (cached) {
      renderXpPanel(lastLevelInfo, { ...cached, source: 'cached' });
      return;
    }
    const measuredRate = computeXpRatePerHour(samples);
    renderXpPanel(lastLevelInfo, measuredRate ? { xpPerHour: measuredRate, source: 'measured' } : null);
  }

  // Le royaume vient d'être connu (ou a changé) : les panneaux ouverts qui
  // attendaient cette information se chargent tout seuls.
  function onRealmKnown() {
    const isOpen = (id) => document.getElementById(id)?.classList.contains('kc-open');
    pollMapOverview(); // le compteur de bâtiments est propre à chaque royaume
    pollMarketWatch();
    if (isOpen('kc-home-panel')) refreshHome();
    if (isOpen('kc-margin-panel')) refreshMarginPanel();
    if (isOpen('kc-events-panel')) refreshMarketEvents();
    if (isOpen('kc-prices-panel')) refreshMarketPrices();
    if (isOpen('kc-realmstats-panel')) refreshRealmStats();
  }

  function refreshXpData() {
    if (xpRefreshInFlight) return Promise.resolve(); // un rafraîchissement est déjà en cours, on ignore ce nouveau clic
    if (lastLevelInfo && Date.now() - lastAuthDataAt < AUTH_DATA_MIN_INTERVAL_MS) {
      renderXpFromLastData();
      return Promise.resolve();
    }
    xpRefreshInFlight = true;
    return fetchAuthData()
      .then((data) => {
        const realmId = data.authCompany.realmId;
        const realmChanged = realmId !== currentRealmId;
        currentRealmId = realmId; // réutilisé par les autres modules, jamais redemandé
        lastLevelInfo = data.levelInfo;
        lastAuthDataAt = Date.now();
        authRetryDelay = 0;
        recordXpSample(data.levelInfo);
        renderXpFromLastData();
        if (realmChanged) onRealmKnown();
      })
      .catch((err) => {
        console.error('[FoxTool] Échec du rafraîchissement XP :', err);
        if (currentRealmId != null) return; // le prochain relevé périodique suffira
        // Premier appel raté : tout l'outil en dépend, on réessaie sans
        // attendre 5 min (5 s, 10 s, 20 s… plafonné à l'intervalle normal).
        authRetryDelay = Math.min(XP_POLL_INTERVAL_MS, Math.max(AUTH_RETRY_MIN_MS, authRetryDelay * 2));
        setTimeout(refreshXpData, authRetryDelay);
      })
      .finally(() => {
        xpRefreshInFlight = false;
      });
  }

  function renderXpPanel(levelInfo, rateInfo) {
    lastKnownLevel = levelInfo.level;
    applyDynamicFavicon(lastKnownLevel);

    const panel = document.getElementById('kc-xp-panel');
    if (!panel) return;
    const locale = localeTag();

    const progressPct = Math.min(100, (levelInfo.experience / levelInfo.experienceToNextLevel) * 100);
    panel.querySelector('#kc-xp-level').textContent = t('xp.level', { level: levelInfo.level, levelName: levelInfo.levelName });
    panel.querySelector('#kc-xp-fill').style.width = `${progressPct.toFixed(1)}%`;
    panel.querySelector('#kc-xp-progress-text').textContent = t('xp.progress', {
      experience: levelInfo.experience.toLocaleString(locale),
      experienceToNextLevel: levelInfo.experienceToNextLevel.toLocaleString(locale),
      pct: progressPct.toFixed(1),
    });

    const rateEl = panel.querySelector('#kc-xp-rate');
    const etaEl = panel.querySelector('#kc-xp-eta');
    const recreationalEl = panel.querySelector('#kc-xp-recreational');
    if (rateInfo) {
      let rateLabel;
      if (rateInfo.source === 'instant' || rateInfo.source === 'cached') {
        const parts = [`${rateInfo.activeCount} ${rateInfo.activeCount > 1 ? t('xp.actives') : t('xp.active')}`];
        if (rateInfo.constructionCount > 0) {
          parts.push(`${rateInfo.constructionCount} ${t('xp.construction')}`);
        }
        if (rateInfo.recreationalCount > 0) {
          parts.push(`${rateInfo.recreationalCount} ${rateInfo.recreationalCount > 1 ? t('xp.recreationals') : t('xp.recreational')}`);
        }
        rateLabel = t('xp.rateInstant', { rate: rateInfo.xpPerHour.toLocaleString(locale), parts: parts.join(', ') });
        if (rateInfo.source === 'cached') {
          const ageMinutes = Math.round((Date.now() - rateInfo.at) / 60000);
          rateLabel += `<br><span class="kc-xp-stale">${t('xp.staleNote', { minutes: ageMinutes })}</span>`;
        }
      } else {
        rateLabel = t('xp.rateMeasured', { rate: Math.round(rateInfo.xpPerHour).toLocaleString(locale) });
      }
      rateEl.innerHTML = rateLabel;
      const remaining = levelInfo.experienceToNextLevel - levelInfo.experience;
      const etaHours = remaining / rateInfo.xpPerHour;
      etaEl.innerHTML = t('xp.etaLine', { duration: formatDuration(etaHours) });
    } else {
      rateEl.textContent = t('xp.unavailable');
      etaEl.textContent = t('xp.unavailableHint');
    }

    // Champs éditables pour le niveau des bâtiments récréatifs — non
    // détectable automatiquement, on le mémorise une fois saisi. Identifiés
    // par l'URL du bâtiment (id stable), pas par leur position dans la
    // liste, qui peut changer si un bâtiment est ajouté/réordonné.
    if (recreationalEl) {
      const count = rateInfo && (rateInfo.source === 'instant' || rateInfo.source === 'cached') ? rateInfo.recreationalCount : 0;
      if (count > 0) {
        const storedLevels = loadRecreationalLevels();
        // Repli pour un ancien format de cache (avant ce correctif) qui
        // n'avait que des noms, pas d'id stable — reste utilisable le temps
        // que le cache expire (3h) sans planter.
        const buildings =
          (rateInfo && rateInfo.recreationalBuildings) ||
          ((rateInfo && rateInfo.recreationalNames) || []).map((name, i) => ({ id: `legacy-${i}`, name }));
        recreationalEl.innerHTML =
          `<p class="kc-xp-recreational-label">${t('xp.recreationalLevelsLabel')}</p>` +
          buildings
            .map((b, i) => {
              const level = storedLevels[b.id] || 1;
              const label = b.name || t('xp.recreationalFallback', { index: i + 1 });
              return `
                <label class="kc-xp-recreational-row">
                  <span>${escapeHtml(label)}</span>
                  <input type="number" min="1" step="1" value="${level}" data-recreational-id="${escapeHtml(b.id)}" />
                </label>
              `;
            })
            .join('');
        recreationalEl.querySelectorAll('input[data-recreational-id]').forEach((input) => {
          input.addEventListener('change', (e) => {
            const id = e.target.getAttribute('data-recreational-id');
            const level = Math.max(1, parseInt(e.target.value, 10) || 1);
            saveRecreationalLevel(id, level);
            refreshXpData();
          });
        });
      } else {
        recreationalEl.innerHTML = '';
      }
    }
  }

  function createXpPanel() {
    const panel = newPanel('kc-xp-panel');
    panel.innerHTML = `
      <span id="kc-xp-status" class="kc-panel-title">${t('xp.title')}</span>
      <div id="kc-xp-body">
        <p id="kc-xp-level">${t('xp.levelPlaceholder')}</p>
        <div id="kc-xp-track"><div id="kc-xp-fill"></div></div>
        <p id="kc-xp-progress-text">${t('xp.progressPlaceholder')}</p>
        <p id="kc-xp-rate">${t('xp.ratePlaceholder')}</p>
        <p id="kc-xp-eta">${t('xp.etaPlaceholder')}</p>
        <div id="kc-xp-history">
          <p id="kc-xp-history-label">${t('xp.historyTitle')}</p>
          <canvas id="kc-xp-sparkline" width="268" height="40"></canvas>
          <p id="kc-xp-history-empty">${t('xp.historyEmpty')}</p>
        </div>
        <div id="kc-xp-recreational"></div>
      </div>
      <div id="kc-xp-footer" class="kc-panel-footer">
        <button id="kc-xp-refresh" type="button" class="kc-btn">${t('common.refresh')}</button>
        <button id="kc-xp-close" type="button" class="kc-btn">${t('common.close')}</button>
      </div>
    `;
    document.body.appendChild(panel);

    panel.querySelector('#kc-xp-refresh').addEventListener('click', () => refreshXpData());
    renderXpSparkline(loadXpSamples());
    panel.querySelector('#kc-xp-close').addEventListener('click', dismissPanels);
  }

  // --- Mini-dashboard des bâtiments de la carte ---
  //
  // Vue d'ensemble triable/filtrable, construite sur computeBuildingOverview()
  // (même lecture DOM que les notifications). Aucun appel réseau — juste ce
  // qui est déjà affiché sur la carte.
  const buildingsState = { buildings: [], search: '', sort: 'remaining_asc' };

  function formatBuildingRemaining(ms) {
    if (ms == null) return t('buildings.noTimer');
    return t('buildings.remaining', { duration: formatMinutes(Math.round(ms / 60000)) });
  }

  const BUILDING_STATUS_LABELS_KEY = {
    active: 'buildings.statusActive',
    construction: 'buildings.statusConstruction',
    recreational: 'buildings.statusRecreational',
  };
  const BUILDING_STATUS_BADGE_CLASS = {
    active: 'kc-phase-boom',
    construction: 'kc-phase-normal',
    recreational: 'kc-phase-recreational',
  };

  function renderBuildingsList() {
    const list = document.getElementById('kc-buildings-list');
    if (!list) return;
    if (buildingsState.buildings.length === 0) {
      list.innerHTML = `<p id="kc-buildings-empty" class="kc-empty">${t('buildings.none')}</p>`;
      return;
    }
    const search = buildingsState.search.trim().toLowerCase();
    let items = buildingsState.buildings.filter((b) => b.name.toLowerCase().includes(search));

    const sorters = {
      remaining_asc: (a, b) => (a.remainingMs ?? Infinity) - (b.remainingMs ?? Infinity),
      remaining_desc: (a, b) => (b.remainingMs ?? -Infinity) - (a.remainingMs ?? -Infinity),
      name_asc: (a, b) => a.name.localeCompare(b.name),
      name_desc: (a, b) => b.name.localeCompare(a.name),
    };
    items = items.slice().sort(sorters[buildingsState.sort] || sorters.remaining_asc);

    if (items.length === 0) {
      list.innerHTML = `<p id="kc-buildings-empty" class="kc-empty">${t('buildings.noMatch')}</p>`;
      return;
    }
    list.innerHTML = items
      .map((b) => {
        const statusKey = BUILDING_STATUS_LABELS_KEY[b.status];
        const badgeClass = BUILDING_STATUS_BADGE_CLASS[b.status] || 'kc-phase-normal';
        const inner = `
          <span class="kc-building-name">${escapeHtml(b.name)}</span>
          <span class="kc-phase-badge ${badgeClass}">${statusKey ? t(statusKey) : ''}</span>
          <span class="kc-building-remaining">${formatBuildingRemaining(b.remainingMs)}</span>
        `;
        return b.id
          ? `<a class="kc-building-row" href="${escapeHtml(b.id)}" target="_blank" rel="noopener noreferrer">${inner}</a>`
          : `<div class="kc-building-row">${inner}</div>`;
      })
      .join('');
  }

  function refreshBuildingsPanel() {
    const overview = computeBuildingOverview();
    const list = document.getElementById('kc-buildings-list');
    if (!overview) {
      buildingsState.buildings = [];
      if (list) list.innerHTML = `<p id="kc-buildings-empty" class="kc-empty">${t('buildings.openToLoad')}</p>`;
      return;
    }
    buildingsState.buildings = overview;
    renderBuildingsList();
  }

  function createBuildingsPanel() {
    const panel = newPanel('kc-buildings-panel');
    panel.innerHTML = `
      <span id="kc-buildings-status" class="kc-panel-title">${t('buildings.title')}</span>
      <div id="kc-buildings-controls" class="kc-panel-controls">
        <input type="text" id="kc-buildings-search" class="kc-field" placeholder="${t('buildings.searchPlaceholder')}" />
        <select id="kc-buildings-sort" class="kc-field">
          <option value="remaining_asc">${t('buildings.sortRemainingAsc')}</option>
          <option value="remaining_desc">${t('buildings.sortRemainingDesc')}</option>
          <option value="name_asc">${t('buildings.sortNameAsc')}</option>
          <option value="name_desc">${t('buildings.sortNameDesc')}</option>
        </select>
      </div>
      <div id="kc-buildings-list">
        <p id="kc-buildings-empty" class="kc-empty">${t('buildings.openToLoad')}</p>
      </div>
      <div id="kc-buildings-footer" class="kc-panel-footer">
        <button id="kc-buildings-refresh" type="button" class="kc-btn">${t('common.refresh')}</button>
        <button id="kc-buildings-close" type="button" class="kc-btn">${t('common.close')}</button>
      </div>
    `;
    document.body.appendChild(panel);

    panel.querySelector('#kc-buildings-search').value = buildingsState.search;
    panel.querySelector('#kc-buildings-sort').value = buildingsState.sort;
    panel.querySelector('#kc-buildings-search').addEventListener('input', (e) => {
      buildingsState.search = e.target.value;
      renderBuildingsList();
    });
    panel.querySelector('#kc-buildings-sort').addEventListener('change', (e) => {
      buildingsState.sort = e.target.value;
      renderBuildingsList();
    });
    panel.querySelector('#kc-buildings-refresh').addEventListener('click', () => refreshBuildingsPanel());
    panel.querySelector('#kc-buildings-close').addEventListener('click', dismissPanels);
  }

  // --- Bloc-notes à onglets ---
  //
  // Notes libres stockées uniquement sur ton ordinateur (Tampermonkey +
  // navigateur) : rien n'est envoyé nulle part. Plusieurs onglets, enregistrement
  // automatique pendant la frappe.
  const NOTES_KEY = 'kc_notes_v1';
  const NOTES_MAX_TABS = 10;
  const NOTES_MAX_NAME_LENGTH = 24;
  const NOTES_MAX_TEXT_LENGTH = 50000;
  const NOTES_SAVE_DELAY_MS = 300;
  let notesSaveTimer = null;

  function newNotesId() {
    return 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  function defaultNotesState() {
    const id = newNotesId();
    return { tabs: [{ id, name: t('notes.defaultName', { n: 1 }), text: '' }], active: id };
  }

  // Les notes sont enregistrées à DEUX endroits :
  //  - le stockage de Tampermonkey (GM_setValue) : propre au script, partagé
  //    entre tous les onglets ET entre simcompanies.com / www.simcompanies.com,
  //    et non effaçable par le jeu ou par un nettoyage des « données du site » ;
  //  - le localStorage du site, en copie de secours.
  // Au chargement on garde la version la plus récente des deux (updatedAt).
  function parseNotesState(raw) {
    try {
      let parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (parsed && parsed.foxtoolBackup && parsed.notes) parsed = parsed.notes; // fichier de sauvegarde complète
      if (!parsed || !Array.isArray(parsed.tabs)) return null;
      const tabs = parsed.tabs
        .filter((tab) => tab && typeof tab.id === 'string')
        .map((tab) => ({
          id: tab.id,
          name: String(tab.name || '').slice(0, NOTES_MAX_NAME_LENGTH) || '—',
          text: String(tab.text || '').slice(0, NOTES_MAX_TEXT_LENGTH),
          reminder: Number.isFinite(tab.reminder) ? tab.reminder : null,
        }));
      if (tabs.length === 0) return null;
      const active = tabs.some((tab) => tab.id === parsed.active) ? parsed.active : tabs[0].id;
      return { tabs, active, updatedAt: Number(parsed.updatedAt) || 0 };
    } catch (err) {
      return null; // JSON corrompu : on ignore cette source
    }
  }

  function readNotesSource(readFn) {
    try {
      const raw = readFn();
      return raw ? parseNotesState(raw) : null;
    } catch (err) {
      return null; // stockage indisponible
    }
  }

  function loadNotesState() {
    const fromGm = readNotesSource(() => (typeof GM_getValue === 'function' ? GM_getValue(NOTES_KEY, null) : null));
    const fromLocal = readNotesSource(() => localStorage.getItem(NOTES_KEY));
    const candidates = [fromGm, fromLocal].filter(Boolean);
    if (candidates.length === 0) return defaultNotesState();
    return candidates.sort((x, y) => y.updatedAt - x.updatedAt)[0];
  }

  let notesState = loadNotesState();

  function saveNotesState() {
    notesState.updatedAt = Date.now();
    writeDurable(NOTES_KEY, JSON.stringify(notesState));
  }

  // Un autre onglet du jeu a modifié les notes : on adopte sa version pour ne
  // jamais écraser ses changements avec un état périmé (sauf si on est en
  // train de taper ici, auquel cas notre saisie, plus récente, l'emporte).
  if (typeof GM_addValueChangeListener === 'function') {
    GM_addValueChangeListener(NOTES_KEY, (name, oldValue, newValue, remote) => {
      if (!remote || notesSaveTimer) return;
      const remoteState = parseNotesState(newValue);
      if (!remoteState) return;
      notesState = remoteState;
      if (document.getElementById('kc-notes-panel')) renderNotesPanel();
    });
  }

  function getActiveNote() {
    return notesState.tabs.find((tab) => tab.id === notesState.active) || notesState.tabs[0];
  }

  function renderNotesTabs() {
    const bar = document.getElementById('kc-notes-tabs');
    if (!bar) return;
    bar.innerHTML = '';
    notesState.tabs.forEach((tab) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'kc-notes-tab' + (tab.id === notesState.active ? ' kc-active' : '');
      btn.textContent = (tab.reminder ? '⏰ ' : '') + tab.name; // textContent : jamais d'HTML interprété depuis un nom saisi
      btn.dataset.noteId = tab.id;
      btn.addEventListener('click', () => {
        flushNotesSave();
        notesState.active = tab.id;
        saveNotesState();
        renderNotesPanel();
      });
      bar.appendChild(btn);
    });
    if (notesState.tabs.length < NOTES_MAX_TABS) {
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'kc-notes-tab kc-notes-add';
      add.textContent = '+';
      add.title = t('notes.add');
      add.setAttribute('aria-label', t('notes.add'));
      add.addEventListener('click', addNotesTab);
      bar.appendChild(add);
    }
  }

  function renderNotesPanel() {
    flushNotesSave(); // ne jamais écraser une frappe pas encore enregistrée
    renderNotesTabs();
    const area = document.getElementById('kc-notes-text');
    if (area) area.value = getActiveNote().text;
    const reminder = document.getElementById('kc-notes-reminder');
    if (reminder) reminder.value = toLocalInputValue(getActiveNote().reminder);
    const del = document.getElementById('kc-notes-delete');
    if (del) del.disabled = notesState.tabs.length <= 1;
  }

  function flushNotesSave() {
    if (notesSaveTimer) {
      clearTimeout(notesSaveTimer);
      notesSaveTimer = null;
      const area = document.getElementById('kc-notes-text');
      if (area) getActiveNote().text = area.value.slice(0, NOTES_MAX_TEXT_LENGTH);
      saveNotesState();
    }
  }

  // Horodatage → valeur d'un champ datetime-local, à l'heure du joueur
  function toLocalInputValue(time) {
    if (!time) return '';
    return new Date(time - new Date(time).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }

  function setReminder(time) {
    flushNotesSave();
    getActiveNote().reminder = time;
    saveNotesState();
    renderNotesPanel();
  }

  // Un rappel échu pendant que le jeu était fermé s'affiche à la réouverture.
  function checkReminders() {
    const now = Date.now();
    const isDue = (tab) => tab.reminder && tab.reminder <= now;
    if (!notesState.tabs.some(isDue)) return;
    flushNotesSave();
    notesState = loadNotesState(); // un autre onglet du jeu l'a peut-être déjà annoncé
    const due = notesState.tabs.filter(isDue);
    if (due.length > 0) {
      const messages = due.map((tab) => {
        tab.reminder = null;
        const firstLine = tab.text.trim().split('\n')[0].slice(0, 120);
        return [`⏰ ${tab.name}${firstLine ? ` : ${firstLine}` : ''}`, `kc-reminder-${tab.id}`];
      });
      saveNotesState();
      messages.forEach(([body, tag]) => announce(body, tag));
    }
    if (document.activeElement?.id !== 'kc-notes-text') renderNotesPanel();
    else renderNotesTabs();
  }

  function addNotesTab() {
    flushNotesSave();
    if (notesState.tabs.length >= NOTES_MAX_TABS) return;
    const id = newNotesId();
    notesState.tabs.push({ id, name: t('notes.defaultName', { n: notesState.tabs.length + 1 }), text: '' });
    notesState.active = id;
    saveNotesState();
    renderNotesPanel();
    const area = document.getElementById('kc-notes-text');
    if (area) area.focus();
  }

  function renameNotesTab() {
    flushNotesSave();
    const note = getActiveNote();
    const name = window.prompt(t('notes.renamePrompt'), note.name);
    if (name == null) return;
    const clean = name.trim().slice(0, NOTES_MAX_NAME_LENGTH);
    if (!clean) return;
    note.name = clean;
    saveNotesState();
    renderNotesTabs();
  }

  function deleteNotesTab() {
    flushNotesSave();
    if (notesState.tabs.length <= 1) return;
    const note = getActiveNote();
    // Supprimer sans confirmation seulement si l'onglet est vide
    if (note.text.trim() && !window.confirm(t('notes.deleteConfirm', { name: note.name }))) return;
    const index = notesState.tabs.indexOf(note);
    notesState.tabs.splice(index, 1);
    notesState.active = notesState.tabs[Math.max(0, index - 1)].id;
    saveNotesState();
    renderNotesPanel();
  }

  // Sauvegarde manuelle : un fichier .json sur ton disque, à l'abri de tout
  // (nettoyage du navigateur, réinstallation de Tampermonkey, changement de PC…).
  function exportNotesToFile() {
    flushNotesSave();
    downloadJson({ foxtoolNotes: 1, exportedAt: new Date().toISOString(), tabs: notesState.tabs, active: notesState.active }, 'foxtool-notes');
  }

  function replaceNotes(imported) {
    flushNotesSave();
    const hasContent = notesState.tabs.some((tab) => tab.text.trim());
    if (hasContent && !window.confirm(t('notes.importConfirm'))) return;
    notesState = imported;
    saveNotesState();
    renderNotesPanel();
  }

  function importNotesFromFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const imported = parseNotesState(reader.result);
      if (!imported) {
        alert(t('alert.importInvalidFile'));
        return;
      }
      replaceNotes(imported);
    };
    reader.onerror = () => alert(t('alert.importReadFailed'));
    reader.readAsText(file);
  }

  function createNotesPanel() {
    const panel = newPanel('kc-notes-panel');
    panel.innerHTML = `
      <span id="kc-notes-status" class="kc-panel-title">${t('notes.title')}</span>
      <div id="kc-notes-tabs"></div>
      <div id="kc-notes-body">
        <textarea id="kc-notes-text" maxlength="${NOTES_MAX_TEXT_LENGTH}" placeholder="${t('notes.placeholder')}" spellcheck="false"></textarea>
        <div id="kc-notes-reminder-row">
          <label for="kc-notes-reminder">⏰ ${t('notes.reminder')}</label>
          <input type="datetime-local" id="kc-notes-reminder" class="kc-field" />
          <button id="kc-notes-reminder-clear" type="button" class="kc-icon-btn" title="${t('notes.reminderClear')}" aria-label="${t('notes.reminderClear')}">×</button>
        </div>
        <p class="kc-options-hint">${t('notes.hint')}</p>
        <div id="kc-notes-backup-row">
          <button id="kc-notes-export" type="button" class="kc-options-reset-btn">${t('notes.export')}</button>
          <label id="kc-notes-import-label" class="kc-options-reset-btn">
            ${t('notes.import')}
            <input type="file" id="kc-notes-import" accept="application/json" />
          </label>
        </div>
      </div>
      <div id="kc-notes-footer" class="kc-panel-footer">
        <button id="kc-notes-rename" type="button" class="kc-btn">${t('notes.rename')}</button>
        <button id="kc-notes-delete" type="button" class="kc-btn">${t('notes.delete')}</button>
        <button id="kc-notes-close" type="button" class="kc-btn">${t('common.close')}</button>
      </div>
    `;
    document.body.appendChild(panel);

    const area = panel.querySelector('#kc-notes-text');
    area.addEventListener('input', () => {
      if (notesSaveTimer) clearTimeout(notesSaveTimer);
      notesSaveTimer = setTimeout(flushNotesSave, NOTES_SAVE_DELAY_MS); // enregistrement différé pendant la frappe
    });
    // Sauvegarde aussi quand on quitte le champ (et à la fermeture : voir pagehide)
    area.addEventListener('blur', flushNotesSave);

    panel.querySelector('#kc-notes-reminder').addEventListener('change', (e) => {
      const time = new Date(e.target.value).getTime();
      if (Number.isFinite(time) && time <= Date.now()) {
        alert(t('notes.reminderPast'));
        renderNotesPanel();
        return;
      }
      setReminder(Number.isFinite(time) ? time : null);
      if (Number.isFinite(time)) askNotificationPermission();
    });
    panel.querySelector('#kc-notes-reminder-clear').addEventListener('click', () => setReminder(null));
    panel.querySelector('#kc-notes-export').addEventListener('click', exportNotesToFile);
    panel.querySelector('#kc-notes-import').addEventListener('change', (e) => {
      importNotesFromFile(e.target.files && e.target.files[0]);
      e.target.value = ''; // permet de réimporter le même fichier
    });
    panel.querySelector('#kc-notes-rename').addEventListener('click', renameNotesTab);
    panel.querySelector('#kc-notes-delete').addEventListener('click', deleteNotesTab);
    panel.querySelector('#kc-notes-close').addEventListener('click', () => {
      flushNotesSave();
      dismissPanels();
    });
    renderNotesPanel();
  }

  // --- Calculatrice flottante ---
  //
  // Fenêtre déplaçable (par la barre de titre) qui reste affichée tant qu'on
  // ne la ferme pas avec la croix : elle ne fait PAS partie des panneaux à
  // fermeture automatique (clic en dehors / autre panneau). Position et état
  // ouvert/fermé sont mémorisés. Aucun eval : le calcul est fait à la main.
  const CALC_KEY = 'kc_calc_v1';
  const CALC_DEFAULT_POS = { x: 24, y: 140 };
  const CALC_MAX_DIGITS = 15;
  const CALC_MIN_VISIBLE_PX = 48; // partie de la barre de titre toujours atteignable à l'écran

  function loadCalcUi() {
    const parsed = parseJson(readDurable(CALC_KEY), {});
    return {
      open: !!parsed.open,
      x: Number.isFinite(parsed.x) ? parsed.x : CALC_DEFAULT_POS.x,
      y: Number.isFinite(parsed.y) ? parsed.y : CALC_DEFAULT_POS.y,
    };
  }

  let calcUi = loadCalcUi();

  function saveCalcUi() {
    writeDurable(CALC_KEY, JSON.stringify(calcUi));
  }

  // Moteur de calcul (état conservé même si la fenêtre est reconstruite)
  let calc = { cur: '0', prev: null, op: null, awaiting: false, done: false, expr: '', error: false };

  function calcReset() {
    calc = { cur: '0', prev: null, op: null, awaiting: false, done: false, expr: '', error: false };
  }

  function calcRound(n) {
    return Number(n.toPrecision(12)); // évite 0,1 + 0,2 = 0,30000000000000004
  }

  function calcNumToString(n) {
    if (!Number.isFinite(n)) return null;
    const r = calcRound(n);
    if (Math.abs(r) >= 1e15 || (r !== 0 && Math.abs(r) < 1e-9)) return r.toExponential(6).replace(/\.?0+e/, 'e');
    return String(r);
  }

  function calcCompute(a, b, op) {
    switch (op) {
      case '+': return a + b;
      case '-': return a - b;
      case '*': return a * b;
      case '/': return b === 0 ? NaN : a / b;
      default: return b;
    }
  }

  function calcSetResult(n) {
    const str = calcNumToString(n);
    if (str == null) {
      calc.error = true;
      calc.cur = '0';
      return false;
    }
    calc.cur = str;
    return true;
  }

  function calcDigit(d) {
    if (calc.error) calcReset();
    if (calc.done) {
      calc.cur = '0';
      calc.prev = null;
      calc.op = null;
      calc.expr = '';
      calc.done = false;
    }
    if (calc.awaiting) {
      calc.cur = '0';
      calc.awaiting = false;
    }
    const digits = calc.cur.replace(/[^0-9]/g, '').length;
    if (digits >= CALC_MAX_DIGITS) return;
    if (calc.cur === '0') calc.cur = d;
    else if (calc.cur === '-0') calc.cur = '-' + d;
    else calc.cur += d;
  }

  function calcDot() {
    if (calc.error) calcReset();
    if (calc.done) {
      calcReset();
    }
    if (calc.awaiting) {
      calc.cur = '0';
      calc.awaiting = false;
    }
    if (!calc.cur.includes('.')) calc.cur += '.';
  }

  function calcOperator(op) {
    if (calc.error) return;
    if (calc.op && !calc.awaiting) {
      // enchaînement : 2 + 3 + … calcule d'abord 2 + 3
      if (!calcSetResult(calcCompute(calc.prev, parseFloat(calc.cur), calc.op))) return;
    }
    calc.prev = parseFloat(calc.cur);
    calc.op = op;
    calc.awaiting = true;
    calc.done = false;
    calc.expr = calcFormat(calcNumToString(calc.prev)) + ' ' + calcOpSymbol(op);
  }

  function calcEquals() {
    if (calc.error || !calc.op) return;
    const b = calc.awaiting ? calc.prev : parseFloat(calc.cur); // « 5 × = » → 5 × 5
    const left = calcFormat(calcNumToString(calc.prev));
    const right = calcFormat(calcNumToString(b));
    const result = calcCompute(calc.prev, b, calc.op);
    const symbol = calcOpSymbol(calc.op);
    if (calcSetResult(result)) calc.expr = left + ' ' + symbol + ' ' + right + ' =';
    else calc.expr = '';
    calc.prev = null;
    calc.op = null;
    calc.awaiting = false;
    calc.done = true;
  }

  function calcPercent() {
    if (calc.error) return;
    const value = parseFloat(calc.cur);
    let result;
    if (calc.op && !calc.awaiting && (calc.op === '+' || calc.op === '-')) result = (calc.prev * value) / 100; // 200 + 10 % → 20
    else result = value / 100;
    calcSetResult(result);
    calc.done = false;
    calc.awaiting = false;
  }

  function calcNegate() {
    if (calc.error || calc.cur === '0') return;
    calc.cur = calc.cur.startsWith('-') ? calc.cur.slice(1) : '-' + calc.cur;
  }

  function calcBackspace() {
    if (calc.error) return calcReset();
    if (calc.done || calc.awaiting) return;
    calc.cur = calc.cur.slice(0, -1);
    if (calc.cur === '' || calc.cur === '-') calc.cur = '0';
  }

  function calcOpSymbol(op) {
    return { '+': '+', '-': '−', '*': '×', '/': '÷' }[op] || op;
  }

  // 1234567.5 → « 1 234 567,5 » (séparateur décimal selon la langue)
  function calcFormat(str) {
    if (str == null) return '';
    if (/e/i.test(str)) return str.replace('.', currentLanguage === 'fr' ? ',' : '.');
    const neg = str.startsWith('-');
    const body = neg ? str.slice(1) : str;
    const [intPart, decPart] = body.split('.');
    const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    const sep = currentLanguage === 'fr' ? ',' : '.';
    return (neg ? '-' : '') + grouped + (decPart !== undefined ? sep + decPart : '');
  }

  function renderCalc() {
    const display = document.getElementById('kc-calc-display');
    const expr = document.getElementById('kc-calc-expr');
    if (!display || !expr) return;
    display.textContent = calc.error ? t('calc.error') : calcFormat(calc.cur);
    expr.textContent = calc.expr || ' ';
    // police réduite quand le nombre est long, pour qu'il reste lisible
    display.classList.toggle('kc-calc-small', display.textContent.length > 12);
  }

  function calcPress(key) {
    if (/^[0-9]$/.test(key)) calcDigit(key);
    else if (key === '.') calcDot();
    else if (['+', '-', '*', '/'].includes(key)) calcOperator(key);
    else if (key === '=') calcEquals();
    else if (key === '%') calcPercent();
    else if (key === 'neg') calcNegate();
    else if (key === 'back') calcBackspace();
    else if (key === 'clear') calcReset();
    renderCalc();
  }

  function clampCalcPosition(x, y, el) {
    const w = (el && el.offsetWidth) || 232; // 0 quand la fenêtre est masquée : on prend alors sa largeur CSS
    const maxX = Math.max(0, window.innerWidth - Math.min(w, CALC_MIN_VISIBLE_PX));
    const maxY = Math.max(0, window.innerHeight - 40);
    return { x: Math.min(Math.max(x, -(w - CALC_MIN_VISIBLE_PX)), maxX), y: Math.min(Math.max(y, 0), maxY) };
  }

  function applyCalcPosition() {
    const el = document.getElementById('kc-calc');
    if (!el) return;
    const pos = clampCalcPosition(calcUi.x, calcUi.y, el);
    el.style.left = pos.x + 'px';
    el.style.top = pos.y + 'px';
  }

  function setCalcOpen(open) {
    calcUi.open = open;
    if (open && !document.getElementById('kc-calc')) createCalcWidget();
    const el = document.getElementById('kc-calc');
    if (el) el.style.display = open ? 'block' : 'none';
    if (open) {
      applyCalcPosition();
      renderCalc();
    }
    saveCalcUi();
  }

  // Place un nombre dans la calculatrice, comme si on venait de le taper :
  // après « 12 × », il devient le second terme.
  function sendToCalc(value) {
    if (!Number.isFinite(value)) return;
    if (calc.error || calc.done) calcReset();
    calc.cur = calcNumToString(value);
    calc.awaiting = false;
    setCalcOpen(true);
  }

  // Mode « viser » : le prochain clic sur la page récupère le nombre visé au
  // lieu d'agir sur le jeu. Échap ou un second clic sur ⌖ annule.
  const PICK_EVENTS = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'];
  let isPicking = false;

  function findNumberAt(el) {
    let node = el;
    for (let depth = 0; node && node !== document.body && depth < 4; depth += 1, node = node.parentElement) {
      const text = (node.innerText ?? node.textContent ?? '').trim();
      if (text.length > 60) return null; // conteneur trop large : on ne devine pas
      const match = text.match(/\$\s*(\d[\d\s.,]*)/) || text.match(/(\d[\d\s.,]*)/);
      if (match) {
        const isOurs = !!node.closest('[id^="kc-"]');
        return parseGameNumber(match[1].replace(/[.,\s]+$/, ''), isOurs ? currentLanguage : gameLanguage());
      }
    }
    return null;
  }

  function onPickEvent(e) {
    if (e.target instanceof Element && e.target.closest('#kc-calc')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.type !== 'click') return;
    const value = findNumberAt(e.target);
    setPicking(false);
    if (Number.isFinite(value)) sendToCalc(value);
    else showToastText(t('calc.pick'), [t('calc.pickNone')]);
  }

  function onPickKey(e) {
    if (e.key !== 'Escape') return;
    e.stopImmediatePropagation();
    setPicking(false);
  }

  function setPicking(active) {
    isPicking = active;
    const method = active ? 'addEventListener' : 'removeEventListener';
    PICK_EVENTS.forEach((type) => window[method](type, onPickEvent, true));
    window[method]('keydown', onPickKey, true);
    document.documentElement.classList.toggle('kc-picking', active);
    document.getElementById('kc-calc-pick')?.classList.toggle('kc-on', active);
  }

  function toggleCalc() {
    setCalcOpen(!calcUi.open);
  }

  function createCalcWidget() {
    const el = document.createElement('div');
    el.id = 'kc-calc';
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', t('calc.title'));
    el.tabIndex = -1;
    el.style.display = 'none';
    const keys = [
      ['clear', 'C', 'kc-calc-fn', t('calc.clear')],
      ['back', '⌫', 'kc-calc-fn', t('calc.backspace')],
      ['%', '%', 'kc-calc-fn', ''],
      ['/', '÷', 'kc-calc-op', ''],
      ['7', '7'], ['8', '8'], ['9', '9'], ['*', '×', 'kc-calc-op', ''],
      ['4', '4'], ['5', '5'], ['6', '6'], ['-', '−', 'kc-calc-op', ''],
      ['1', '1'], ['2', '2'], ['3', '3'], ['+', '+', 'kc-calc-op', ''],
      ['neg', '±', 'kc-calc-fn', ''], ['0', '0'], ['.', currentLanguage === 'fr' ? ',' : '.'], ['=', '=', 'kc-calc-eq', ''],
    ];
    el.innerHTML = `
      <div id="kc-calc-header">
        <span id="kc-calc-title">${t('calc.title')}</span>
        <button id="kc-calc-pick" type="button" class="kc-icon-btn" aria-label="${t('calc.pick')}" title="${t('calc.pick')}">⌖</button>
        <button id="kc-calc-close" type="button" aria-label="${t('calc.close')}" title="${t('calc.close')}">×</button>
      </div>
      <div id="kc-calc-screen">
        <div id="kc-calc-expr">&nbsp;</div>
        <div id="kc-calc-display">0</div>
      </div>
      <div id="kc-calc-keys">
        ${keys
          .map(([k, label, cls, tip]) => `<button type="button" class="kc-calc-key ${cls || ''}" data-key="${k}"${tip ? ` title="${tip}" aria-label="${tip}"` : ''}>${label}</button>`)
          .join('')}
      </div>
    `;
    document.body.appendChild(el);

    el.querySelector('#kc-calc-keys').addEventListener('click', (e) => {
      const btn = e.target.closest('.kc-calc-key');
      if (btn) calcPress(btn.dataset.key);
    });
    el.querySelector('#kc-calc-pick').addEventListener('click', () => setPicking(!isPicking));
    el.querySelector('#kc-calc-close').addEventListener('click', () => {
      setPicking(false);
      setCalcOpen(false);
    });

    // Clavier : seulement quand la calculatrice a le focus, sans jamais
    // laisser la frappe remonter jusqu'aux raccourcis du jeu.
    const keyMap = { ',': '.', x: '*', X: '*', Enter: '=', Delete: 'clear', Escape: 'clear', Backspace: 'back' };
    ['keyup', 'keypress'].forEach((evt) => el.addEventListener(evt, (e) => e.stopPropagation()));
    el.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const key = keyMap[e.key] || e.key;
      if (/^[0-9]$/.test(key) || ['.', '+', '-', '*', '/', '=', '%', 'clear', 'back'].includes(key)) {
        e.preventDefault();
        calcPress(key);
      }
    });
    el.addEventListener('pointerdown', () => el.focus({ preventScroll: true }));

    // Déplacement par la barre de titre (souris et tactile)
    const header = el.querySelector('#kc-calc-header');
    let drag = null;
    header.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      drag = { dx: e.clientX - (parseFloat(el.style.left) || 0), dy: e.clientY - (parseFloat(el.style.top) || 0), id: e.pointerId };
      if (header.setPointerCapture) header.setPointerCapture(e.pointerId);
      header.classList.add('kc-dragging');
      e.preventDefault();
    });
    header.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      calcUi.x = e.clientX - drag.dx;
      calcUi.y = e.clientY - drag.dy;
      applyCalcPosition();
    });
    const endDrag = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      drag = null;
      header.classList.remove('kc-dragging');
      const pos = clampCalcPosition(calcUi.x, calcUi.y, el);
      calcUi.x = pos.x;
      calcUi.y = pos.y;
      saveCalcUi();
    };
    header.addEventListener('pointerup', endDrag);
    header.addEventListener('pointercancel', endDrag);

    applyCalcPosition();
    renderCalc();
    if (calcUi.open) el.style.display = 'block';
  }

  // Si la fenêtre du navigateur rétrécit, la calculatrice ne doit pas rester hors d'écran
  window.addEventListener('resize', applyCalcPosition);

  // --- Badges VWAP sur la Bourse ---
  //
  // Sur une page /market/resource/{id}/, chaque ligne d'annonce porte un
  // attribut aria-label du type "ordre de marché, prix $2,3, quantité 913,
  // qualité 0, offert par l'entreprise X" — un attribut d'accessibilité,
  // donc a priori plus stable qu'une classe CSS générée. On en extrait
  // prix/quantité/qualité sans avoir à déchiffrer l'icône d'étoile.
  //
  // On compare chaque prix au VWAP (prix moyen pondéré, API SimcoTools) de
  // la même qualité, et on affiche un badge si l'écart dépasse ±5%.

  const VWAP_BADGE_THRESHOLD_PCT = 1;
  const MARKET_ROW_SELECTOR = 'tr[aria-label*="ordre de march"], tr[aria-label*="arket order"]';
  const MARKET_ROW_ARIA_REGEX = /(prix|price)\s*\$\s*(\d[\d\s.,]*?),\s*(?:quantité|quantity)\s*\d[\d\s.,]*?,\s*(?:qualité|quality)\s*(\d+)/i;

  function getMarketResourceIdFromUrl() {
    const match = location.pathname.match(/\/market\/resource\/(\d+)/);
    return match ? parseInt(match[1], 10) : null;
  }

  function parseMarketRowAria(row) {
    const label = row.getAttribute('aria-label') || '';
    const match = label.match(MARKET_ROW_ARIA_REGEX);
    if (!match) return null;
    return {
      price: parseGameNumber(match[2], match[1].toLowerCase() === 'price' ? 'en' : 'fr'),
      quality: parseInt(match[3], 10),
    };
  }

  function fetchVwapMap(realmId, resourceId) {
    return gmFetchJson(`https://api.simcotools.com/v1/realms/${realmId}/market/vwaps/${resourceId}`).then((data) => {
      const list = Array.isArray(data) ? data : Array.isArray(data && data.vwaps) ? data.vwaps : [];
      const map = {};
      list.forEach((entry) => {
        const existing = map[entry.quality];
        // on garde la donnée la plus récente si plusieurs entrées pour la même qualité
        if (!existing || new Date(entry.datetime) > new Date(existing.datetime)) {
          map[entry.quality] = entry;
        }
      });
      const vwapByQuality = {};
      Object.keys(map).forEach((q) => {
        vwapByQuality[q] = map[q].vwap;
      });
      return vwapByQuality;
    });
  }

  // État partagé du VWAP affiché — inclut le realm (sinon un résidu d'un
  // autre royaume pourrait fausser l'affichage) et un horodatage (pour
  // rafraîchir périodiquement même si on reste longtemps sur la même
  // ressource, plutôt que de garder un VWAP figé indéfiniment).
  const vwapState = { resourceId: null, realmId: null, map: null, fetchedAt: 0 };
  const VWAP_MAX_AGE_MS = 10 * 60 * 1000; // au-delà de 10 min, on redemande un VWAP frais
  let vwapInFlightKey = null; // "royaume:ressource" en cours de chargement : une seule requête à la fois par ressource

  function clearVwapBadge(row) {
    delete row.dataset.kcVwapKey;
    row.querySelector('.kc-vwap-badge')?.remove();
  }

  function applyVwapBadges() {
    if (!vwapState.map) return;
    document.querySelectorAll(MARKET_ROW_SELECTOR).forEach((row) => {
      // Le jeu réutilise ses lignes : si le prix ou la qualité affichés ont
      // changé, l'ancien badge ne vaut plus rien et doit être recalculé.
      const renderKey = `${vwapState.fetchedAt}|${row.getAttribute('aria-label')}`;
      if (row.dataset.kcVwapKey === renderKey) return;
      clearVwapBadge(row);
      row.dataset.kcVwapKey = renderKey;

      const parsed = parseMarketRowAria(row);
      if (!parsed) return;
      const vwap = vwapState.map[parsed.quality];
      if (vwap == null || vwap <= 0) return;
      const diffPct = ((parsed.price - vwap) / vwap) * 100;
      if (Math.abs(diffPct) < VWAP_BADGE_THRESHOLD_PCT) return; // écart trop faible, pas de badge

      const priceCell = row.querySelector('td.css-2qga7i') || row.querySelector('td:last-child');
      if (!priceCell) return;
      const badge = document.createElement('span');
      badge.className = `kc-vwap-badge ${diffPct < 0 ? 'kc-vwap-cheap' : 'kc-vwap-expensive'}`;
      badge.textContent = `${diffPct < 0 ? '🟢' : '🔴'} ${diffPct > 0 ? '+' : ''}${diffPct.toFixed(0)}%`;
      badge.title = t('vwap.tooltipMarket', { quality: parsed.quality, vwap: vwap.toFixed(3) });
      priceCell.appendChild(badge);
    });
  }

  function refreshVwapForResource(resourceId) {
    const realmId = currentRealmId;
    const key = `${realmId}:${resourceId}`;
    if (vwapInFlightKey === key || !canRetry(`vwap:${key}`)) return;
    vwapInFlightKey = key;
    fetchVwapMap(realmId, resourceId)
      .then((map) => {
        noteSuccess(`vwap:${key}`);
        if (vwapInFlightKey !== key) return; // le joueur est déjà passé à une autre ressource
        Object.assign(vwapState, { resourceId, realmId, map, fetchedAt: Date.now() });
        if (getMarketResourceIdFromUrl() === resourceId) applyVwapBadges();
      })
      .catch((err) => {
        noteFailure(`vwap:${key}`);
        console.error('[FoxTool] Échec du chargement du VWAP :', err);
      })
      .finally(() => {
        if (vwapInFlightKey === key) vwapInFlightKey = null;
      });
  }

  function checkMarketPage() {
    const resourceId = getMarketResourceIdFromUrl();
    if (resourceId == null || currentRealmId == null) return;
    if (resourceId !== vwapState.resourceId || currentRealmId !== vwapState.realmId) {
      // Autre ressource : ses lignes ne doivent pas garder les badges de la précédente
      document.querySelectorAll(MARKET_ROW_SELECTOR).forEach(clearVwapBadge);
      refreshVwapForResource(resourceId);
      return;
    }
    if (Date.now() - vwapState.fetchedAt > VWAP_MAX_AGE_MS) refreshVwapForResource(resourceId);
    applyVwapBadges(); // nouvelles lignes ou prix modifiés : aucun appel réseau
  }

  // --- Événements (API native du jeu) ---
  //
  // api.simcotools.com est un domaine différent de simcompanies.com : un
  // fetch() classique serait bloqué par le CORS du navigateur. On utilise
  // GM_xmlhttpRequest, prévu pour ça par Tampermonkey, pour une API 100%
  // publique et documentée (aucune signature, aucun cookie nécessaire).

  // Après un échec, on espace les essais (5 s, 10 s, 20 s… 5 min au plus) au
  // lieu de relancer une requête à chaque vérification de la page.
  const RETRY_MIN_MS = 5 * 1000;
  const RETRY_MAX_MS = 5 * 60 * 1000;
  const retryState = new Map(); // clé → { failures, nextAt }

  function canRetry(key) {
    const state = retryState.get(key);
    return !state || Date.now() >= state.nextAt;
  }

  function noteFailure(key) {
    const failures = (retryState.get(key)?.failures || 0) + 1;
    retryState.set(key, { failures, nextAt: Date.now() + Math.min(RETRY_MAX_MS, RETRY_MIN_MS * 2 ** (failures - 1)) });
  }

  function noteSuccess(key) {
    retryState.delete(key);
  }

  // SimcoTools accepte 2 requêtes par seconde, avec de courtes rafales. On
  // reste nettement en dessous : 5 d'affilée au plus, puis une toutes les
  // 600 ms (cas d'une longue liste de contrats).
  const SIMCOTOOLS_BURST = 5;
  const SIMCOTOOLS_SPACING_MS = 600;
  let simcotoolsNextSlot = 0;

  function waitForSimcotoolsSlot() {
    const now = Date.now();
    simcotoolsNextSlot = Math.max(simcotoolsNextSlot, now - SIMCOTOOLS_BURST * SIMCOTOOLS_SPACING_MS) + SIMCOTOOLS_SPACING_MS;
    const delay = simcotoolsNextSlot - now;
    return delay > 0 ? new Promise((resolve) => setTimeout(resolve, delay)) : Promise.resolve();
  }

  const simcotoolsInFlight = new Map(); // même adresse demandée deux fois en même temps : une seule requête

  function gmFetchJson(url, language = 'fr') {
    const key = `${language} ${url}`;
    if (!simcotoolsInFlight.has(key)) {
      const request = waitForSimcotoolsSlot()
        .then(() => gmRequestJson(url, language))
        .finally(() => simcotoolsInFlight.delete(key));
      simcotoolsInFlight.set(key, request);
    }
    return simcotoolsInFlight.get(key);
  }

  function gmRequestJson(url, language) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'GET',
        url,
        headers: { 'Accept-Language': language },
        timeout: FETCH_TIMEOUT_MS,
        onload: (res) => {
          if (res.status < 200 || res.status >= 300) {
            reject(new Error(`Requête échouée (statut ${res.status}) : ${url}`));
            return;
          }
          try {
            resolve(JSON.parse(res.responseText));
          } catch (err) {
            reject(err);
          }
        },
        onerror: () => reject(new Error(`Échec réseau : ${url}`)),
        ontimeout: () => reject(new Error(`Délai dépassé : ${url}`)),
      });
    });
  }

  // Cache des noms de ressources (id → nom), récupéré une fois via SimcoTools
  // et réutilisé — ce endpoint est simple (id + nom) donc peu de risque du
  // genre de surprises de nommage rencontrées ailleurs.
  // Un cache par royaume et par langue : les contrats ont besoin des noms
  // français affichés par le jeu, les panneaux de la langue de l'outil.
  const resourcesCache = new Map();

  function fetchResources(realmId, language = currentLanguage) {
    const key = `${realmId}:${language}`;
    if (resourcesCache.has(key)) return Promise.resolve(resourcesCache.get(key));
    return gmFetchJson(`https://api.simcotools.com/v1/realms/${realmId}/resources?disable_pagination=true`, language).then((data) => {
      const list = Array.isArray(data) ? data : Array.isArray(data.resources) ? data.resources : [];
      const resources = list
        .filter((r) => r && r.name)
        .map((r) => ({ id: r.id, name: String(r.name), transportation: Number(r.transportation) || 0 }));
      resourcesCache.set(key, resources);
      return resources;
    });
  }

  function fetchResourceNames(realmId, language) {
    return fetchResources(realmId, language).then((resources) => Object.fromEntries(resources.map((r) => [r.id, r.name])));
  }

  function fetchMarketEvents(realmId) {
    return fetchJson(`/api/v3/encyclopedia/events/${realmId}/`).then((data) => (Array.isArray(data.events) ? data.events : []));
  }

  function formatDaysHoursOnly(totalHours) {
    if (!isFinite(totalHours) || totalHours < 0) return '—';
    const days = Math.floor(totalHours / 24);
    const hrs = Math.floor(totalHours % 24);
    return days > 0 ? `${days}${t('unit.day')} ${hrs}h` : `${hrs}h`;
  }

  function formatShortDate(dateStr) {
    return new Date(dateStr).toLocaleDateString(localeTag(), { day: '2-digit', month: '2-digit', year: '2-digit' });
  }

  function renderEventRow(event, resourceNames) {
    const now = Date.now();
    const untilMs = new Date(event.until).getTime();
    const hoursLeft = (untilMs - now) / 3_600_000;
    const modifier = event.speedModifier;
    const resourceName = resourceNames[event.kind] || t('events.resourceFallback', { kind: event.kind });
    const modifierClass = modifier > 0 ? 'kc-positive' : 'kc-negative';
    const modifierText = `${modifier > 0 ? '+' : ''}${modifier}%`;
    const isIngredient = loadSettings().hasRestaurants && RESTAURANT_INGREDIENT_IDS.has(event.kind);
    return `
      <tr class="kc-event-row">
        <td class="kc-event-resource">${escapeHtml(resourceName)}${isIngredient ? ' <span class="kc-event-tag">🍽️</span>' : ''}</td>
        <td class="kc-event-modifier ${modifierClass}">${modifierText}</td>
        <td class="kc-event-until">${formatDaysHoursOnly(hoursLeft)}</td>
        <td class="kc-event-since">${formatShortDate(event.since)}</td>
      </tr>
    `;
  }

  let lastFetchedEvents = [];
  let lastResourceNames = {};

  function renderEventsPanel(events, resourceNames) {
    const panel = document.getElementById('kc-events-panel');
    if (!panel) return;
    const body = panel.querySelector('#kc-events-body');
    const now = Date.now();
    const active = events
      .filter((e) => new Date(e.until).getTime() > now)
      .sort((a, b) => new Date(b.since) - new Date(a.since));

    if (active.length === 0) {
      body.innerHTML = `<p id="kc-events-empty" class="kc-empty">${t('events.none')}</p>`;
      return;
    }
    body.innerHTML = `
      <table class="kc-events-table">
        <thead>
          <tr>
            <th>${t('events.colResource')}</th>
            <th>${t('events.colModifier')}</th>
            <th>${t('events.colUntil')}</th>
            <th>${t('events.colSince')}</th>
          </tr>
        </thead>
        <tbody>
          ${active.map((e) => renderEventRow(e, resourceNames)).join('')}
        </tbody>
      </table>
    `;
  }

  let eventsRefreshInFlight = false;

  function refreshMarketEvents() {
    if (eventsRefreshInFlight) return Promise.resolve(); // un rafraîchissement est déjà en cours, on ignore ce nouveau clic
    const panel = document.getElementById('kc-events-panel');
    if (panel) {
      panel.querySelector('#kc-events-body').innerHTML = `<p id="kc-events-empty" class="kc-empty">${t('common.loading')}</p>`;
    }
    if (currentRealmId == null) {
      if (panel) {
        panel.querySelector('#kc-events-body').innerHTML = `<p id="kc-events-empty" class="kc-empty">${t('common.waitingGameData')}</p>`;
      }
      return Promise.resolve();
    }
    eventsRefreshInFlight = true;
    return Promise.all([fetchMarketEvents(currentRealmId), fetchResourceNames(currentRealmId)])
      .then(([events, resourceNames]) => {
        lastFetchedEvents = events;
        lastResourceNames = resourceNames;
        renderEventsPanel(events, resourceNames);
      })
      .catch((err) => {
        console.error('[FoxTool] Échec du chargement des événements marché :', err);
        if (panel) {
          panel.querySelector('#kc-events-body').innerHTML = `<p id="kc-events-empty" class="kc-empty">${t('common.loadFailed')}</p>`;
        }
      })
      .finally(() => {
        eventsRefreshInFlight = false;
      });
  }

  function createEventsPanel() {
    const panel = newPanel('kc-events-panel');
    panel.innerHTML = `
      <span id="kc-events-status" class="kc-panel-title">${t('events.title')}</span>
      <div id="kc-events-body">
        <p id="kc-events-empty" class="kc-empty">${t('events.openToLoad')}</p>
      </div>
      <div id="kc-events-footer" class="kc-panel-footer">
        <button id="kc-events-refresh" type="button" class="kc-btn">${t('common.refresh')}</button>
        <button id="kc-events-close" type="button" class="kc-btn">${t('common.close')}</button>
      </div>
    `;
    document.body.appendChild(panel);
    panel.querySelector('#kc-events-refresh').addEventListener('click', () => refreshMarketEvents());
    panel.querySelector('#kc-events-close').addEventListener('click', dismissPanels);
  }

  // --- Options ---

  // Liste des couleurs personnalisables du chat — un tableau plutôt que du
  // HTML répété à la main, plus simple à faire évoluer.
  const CHAT_COLOR_FIELDS = [
    { id: 'own-bg', settingKey: 'chatOwnBubbleColor', labelKey: 'chatColor.ownBg' },
    { id: 'own-text', settingKey: 'chatOwnTextColor', labelKey: 'chatColor.ownText' },
    { id: 'other-bg', settingKey: 'chatOtherBubbleColor', labelKey: 'chatColor.otherBg' },
    { id: 'other-text', settingKey: 'chatOtherBubbleTextColor', labelKey: 'chatColor.otherText' },
    { id: 'conv-bg', settingKey: 'chatConversationBgColor', labelKey: 'chatColor.convBg' },
    { id: 'sender-name', settingKey: 'chatSenderNameColor', labelKey: 'chatColor.senderName' },
    { id: 'timestamp', settingKey: 'chatTimestampColor', labelKey: 'chatColor.timestamp' },
    { id: 'section-header', settingKey: 'chatSectionHeaderColor', labelKey: 'chatColor.sectionHeader' },
    { id: 'input-bg', settingKey: 'chatInputBgColor', labelKey: 'chatColor.inputBg' },
    { id: 'input-text', settingKey: 'chatInputTextColor', labelKey: 'chatColor.inputText' },
    { id: 'ticker-scrollbar', settingKey: 'resourceTickerScrollbarColor', labelKey: 'chatColor.tickerScrollbar' },
    { id: 'resource-card-bg', settingKey: 'resourceCardBgColor', labelKey: 'chatColor.resourceCardBg' },
    { id: 'exchange-resource-icon-bg', settingKey: 'exchangeResourceIconBgColor', labelKey: 'chatColor.exchangeResourceIconBg' },
    { id: 'page-bg', settingKey: 'pageBgColor', labelKey: 'chatColor.pageBg' },
    { id: 'top-bar', settingKey: 'topBarColor', labelKey: 'chatColor.topBar' },
    { id: 'bottom-bar', settingKey: 'bottomBarColor', labelKey: 'chatColor.bottomBar' },
    { id: 'stat-bar-text', settingKey: 'statBarTextColor', labelKey: 'chatColor.statBarText' },
    { id: 'mention-bg', settingKey: 'mentionBgColor', labelKey: 'chatColor.mentionBg' },
    { id: 'active-contact-bg', settingKey: 'activeContactBgColor', labelKey: 'chatColor.activeContactBg' },
    { id: 'mention-link', settingKey: 'mentionLinkColor', labelKey: 'chatColor.mentionLink' },
    { id: 'scrollbar', settingKey: 'chatScrollbarColor', labelKey: 'chatColor.scrollbar' },
  ];

  // --- Thèmes prêts à l'emploi et codes de partage ---
  const THEMES = [
    { id: 'fox', page: '#1a1410', bar: '#24180f', surface: '#33241a', own: '#a8560f', text: '#f5e9dc', muted: '#b39b85', accent: '#e8a33d' },
    { id: 'ocean', page: '#0b1b2b', bar: '#0f2438', surface: '#17344d', own: '#1f6f9c', text: '#e3f1fa', muted: '#8fb0c6', accent: '#4fc3f7' },
    { id: 'forest', page: '#101a13', bar: '#16241a', surface: '#213528', own: '#3b7a4a', text: '#e6f2e8', muted: '#95b09b', accent: '#8bc34a' },
    { id: 'amethyst', page: '#17111f', bar: '#20172c', surface: '#31243f', own: '#7446a8', text: '#f0e8f8', muted: '#ab98c0', accent: '#c792ea' },
    { id: 'contrast', page: '#000000', bar: '#0a0a0a', surface: '#1c1c1c', own: '#005a9e', text: '#ffffff', muted: '#c8c8c8', accent: '#ffd400' },
  ];

  function themeToSettings(theme) {
    const colors = {
      chatOwnBubbleColor: theme.own,
      chatOwnTextColor: '#ffffff',
      chatOtherBubbleColor: theme.surface,
      chatOtherBubbleTextColor: theme.text,
      chatConversationBgColor: theme.page,
      chatSenderNameColor: theme.accent,
      chatTimestampColor: theme.muted,
      chatSectionHeaderColor: theme.text,
      chatInputBgColor: theme.surface,
      chatInputTextColor: theme.text,
      resourceTickerScrollbarColor: theme.accent,
      resourceCardBgColor: theme.surface,
      exchangeResourceIconBgColor: theme.surface,
      pageBgColor: theme.page,
      topBarColor: theme.bar,
      bottomBarColor: theme.bar,
      statBarTextColor: '#ffffff',
      mentionBgColor: theme.bar,
      activeContactBgColor: theme.own,
      mentionLinkColor: theme.accent,
      chatScrollbarColor: theme.accent,
    };
    Object.keys(colors).forEach((key) => {
      colors[`${key}Alpha`] = 100;
    });
    return colors;
  }

  // Code « FOX1-… » : 4 octets par couleur (rouge, vert, bleu, opacité) dans
  // l'ordre de CHAT_COLOR_FIELDS, puis un octet de contrôle. Cet ordre fait
  // partie du format : une nouvelle couleur s'ajoute à la FIN de la liste.
  const THEME_CODE_PREFIX = 'FOX1-';

  function checksum(bytes) {
    return bytes.reduce((sum, b) => (sum * 31 + b) % 251, 7);
  }

  function encodeTheme(settings) {
    const bytes = [];
    CHAT_COLOR_FIELDS.forEach((f) => {
      const hex = settings[f.settingKey];
      bytes.push(parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), settings[`${f.settingKey}Alpha`]);
    });
    bytes.push(checksum(bytes));
    return THEME_CODE_PREFIX + btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  // Renvoie les couleurs du code, ou null s'il est incomplet ou mal recopié.
  function decodeTheme(code) {
    const compact = code.replace(/\s/g, '');
    if (!compact.startsWith(THEME_CODE_PREFIX)) return null;
    let bytes;
    try {
      bytes = Array.from(atob(compact.slice(THEME_CODE_PREFIX.length).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    } catch (err) {
      return null;
    }
    const control = bytes.pop();
    if (bytes.length === 0 || bytes.length % 4 !== 0 || bytes.length / 4 > CHAT_COLOR_FIELDS.length || checksum(bytes) !== control) return null;
    const colors = {};
    for (let i = 0; i < bytes.length / 4; i += 1) {
      const [r, g, b, alpha] = bytes.slice(i * 4, i * 4 + 4);
      const { settingKey } = CHAT_COLOR_FIELDS[i];
      colors[settingKey] = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
      colors[`${settingKey}Alpha`] = alpha;
    }
    return sanitizeSettings(colors);
  }

  // --- Diagnostic ---
  //
  // Une mise à jour du jeu peut rendre un repère introuvable sans qu'aucune
  // erreur n'apparaisse. Ce contrôle dit, pour la page affichée, ce que
  // l'outil reconnaît encore.
  const GAME_CLASSES = ['css-4hxmqy', 'css-1h4m491', 'css-15aq8s1', 'css-50zrmy', 'css-12lfnwr', 'css-1k853ki', 'css-q07d9g', 'css-1p8iboq', 'css-15rmbqw', 'css-1tkqeqv', 'css-2iawg9', 'css-l1ucdn', 'css-19nouqw'];

  function runDiagnostic() {
    const count = (selector) => document.querySelectorAll(selector).length;
    const onMarket = getMarketResourceIdFromUrl() != null;
    const onContracts = location.pathname.includes('/warehouse/incoming-contracts/');
    const rows = Array.from(document.querySelectorAll(MARKET_ROW_SELECTOR));
    const contracts = Array.from(document.querySelectorAll(CONTRACT_ROW_SELECTOR));
    const buildingCount = count(BUILDING_SELECTOR);
    const readBuildings = computeBuildingOverview() || [];
    const ratio = (read, total) => ({ state: read > 0 ? 'ok' : 'warn', detail: `${read}/${total}` });
    const elsewhere = (key) => ({ state: 'off', detail: t(key) });
    const warehouseCheck = () => {
      const stock = readWarehousePage();
      return { state: stock ? 'ok' : 'warn', detail: stock ? t('diag.qualities', { count: Object.keys(stock.qualities).length }) : t('diag.notFound') };
    };
    const classesFound = GAME_CLASSES.filter((c) => count(`.${c}`) > 0).length;
    return [
      { label: 'diag.realm', state: currentRealmId != null ? 'ok' : 'warn', detail: currentRealmId != null ? String(currentRealmId) : t('diag.notFound') },
      { label: 'diag.level', state: findLevelBadgeElement() ? 'ok' : 'warn', detail: findLevelBadgeElement() ? 'OK' : t('diag.notFound') },
      { label: 'diag.buildings', ...(buildingCount > 0 ? ratio(readBuildings.length, buildingCount) : elsewhere('diag.goMap')) },
      { label: 'diag.timers', ...(readBuildings.length > 0 ? ratio(readBuildings.filter((b) => b.remainingMs != null).length, readBuildings.length) : elsewhere('diag.goMap')) },
      { label: 'diag.market', ...(onMarket ? ratio(rows.filter(parseMarketRowAria).length, rows.length) : elsewhere('diag.goMarket')) },
      { label: 'diag.contracts', ...(onContracts ? ratio(contracts.filter(parseContractAria).length, contracts.length) : elsewhere('diag.goContracts')) },
      { label: 'diag.warehouse', ...(/\/warehouse\/[^/]+\/?$/.test(location.pathname) && !onContracts ? warehouseCheck() : elsewhere('diag.goWarehouse')) },
      { label: 'diag.colors', state: classesFound > 0 ? 'ok' : 'off', detail: `${classesFound}/${GAME_CLASSES.length}` },
      { label: 'diag.storage', state: HAS_GM_STORAGE ? 'ok' : 'warn', detail: HAS_GM_STORAGE ? 'Tampermonkey' : t('diag.browserOnly') },
    ];
  }

  function renderDiagnostic() {
    const container = document.getElementById('kc-diag-results');
    if (!container) return;
    const icons = { ok: '✓', warn: '⚠', off: '–' };
    container.innerHTML =
      runDiagnostic()
        .map(
          (r) => `
            <div class="kc-diag-row">
              <span>${t(r.label)}</span>
              <span class="kc-diag-state kc-diag-${r.state}">${icons[r.state]} ${escapeHtml(r.detail)}</span>
            </div>
          `
        )
        .join('') + `<p class="kc-options-hint">${t('diag.legend', { version: CURRENT_SCRIPT_VERSION || '?' })}</p>`;
    const panel = container.closest('.kc-panel');
    panel.scrollTop = panel.scrollHeight; // le résultat s'affiche tout en bas
  }

  function createOptionsPanel() {
    const panel = newPanel('kc-options-panel');
    const settings = loadSettings();
    panel.innerHTML = `
      <span id="kc-options-status" class="kc-panel-title">${t('options.title')}</span>
      <div id="kc-options-body">
        <label class="kc-options-row">
          <input type="checkbox" id="kc-options-restaurants" ${settings.hasRestaurants ? 'checked' : ''} />
          <span>${t('options.restaurants')}</span>
        </label>
        <p class="kc-options-hint">${t('options.restaurantsHint')}</p>
        <label class="kc-options-row" style="margin-top:14px;">
          <input type="checkbox" id="kc-options-notify-buildings" ${settings.notifyBuildingsEnabled ? 'checked' : ''} />
          <span>${t('options.notifyBuildings')}</span>
        </label>
        <p class="kc-options-hint">${t('options.notifyBuildingsHint')}</p>
        <label class="kc-options-row" style="margin-top:14px;">
          <input type="checkbox" id="kc-options-notify-phase" ${settings.notifyPhase ? 'checked' : ''} />
          <span>${t('options.notifyPhase')}</span>
        </label>
        <label class="kc-options-row" style="margin-top:8px;">
          <input type="checkbox" id="kc-options-notify-events" ${settings.notifyEvents ? 'checked' : ''} />
          <span>${t('options.notifyEvents')}</span>
        </label>
        <p class="kc-options-hint">${t('options.notifyHint')}</p>
        <label class="kc-options-row" style="margin-top:14px;" for="kc-options-next"><span>${t('options.next')}</span></label>
        <select id="kc-options-next" class="kc-field kc-block-field">
          ${SETTINGS_CHOICES.nextBuildingDisplay
            .map((mode) => `<option value="${mode}" ${settings.nextBuildingDisplay === mode ? 'selected' : ''}>${t(`options.next.${mode}`)}</option>`)
            .join('')}
        </select>
        <p class="kc-options-hint">${t('options.nextHint')}</p>
        <label class="kc-options-row" style="margin-top:14px;justify-content:space-between;">
          <span>${t('options.language')}</span>
        </label>
        <select id="kc-options-language" style="margin-top:8px;width:100%;">
          <option value="fr" ${settings.language === 'fr' ? 'selected' : ''}>Français</option>
          <option value="en" ${settings.language === 'en' ? 'selected' : ''}>English</option>
        </select>
        <p class="kc-options-hint">${t('options.languageHint')}</p>
        <button id="kc-options-diagnostic" type="button" class="kc-options-reset-btn">${t('diag.run')}</button>
        <div id="kc-diag-results"></div>
      </div>
      <div id="kc-options-footer" class="kc-panel-footer">
        <button id="kc-options-close" type="button" class="kc-btn">${t('common.close')}</button>
      </div>
    `;
    document.body.appendChild(panel);

    [
      ['phase', 'notifyPhase'],
      ['events', 'notifyEvents'],
    ].forEach(([id, key]) => {
      panel.querySelector(`#kc-options-notify-${id}`).addEventListener('change', (e) => {
        saveSettings({ [key]: e.target.checked });
        if (e.target.checked) askNotificationPermission();
      });
    });
    panel.querySelector('#kc-options-next').addEventListener('change', (e) => {
      saveSettings({ nextBuildingDisplay: e.target.value });
      renderNextBuilding();
    });
    panel.querySelector('#kc-options-diagnostic').addEventListener('click', renderDiagnostic);
    panel.querySelector('#kc-options-restaurants').addEventListener('change', (e) => {
      saveSettings({ hasRestaurants: e.target.checked });
      renderEventsPanel(lastFetchedEvents, lastResourceNames); // ré-affiche instantanément sans nouvel appel réseau
    });

    panel.querySelector('#kc-options-notify-buildings').addEventListener('change', (e) => {
      const checkbox = e.target;
      if (!checkbox.checked) {
        saveSettings({ notifyBuildingsEnabled: false });
        return;
      }
      if (!('Notification' in window)) {
        alert(t('alert.notifPermissionDenied'));
        checkbox.checked = false;
        return;
      }
      if (Notification.permission === 'granted') {
        saveSettings({ notifyBuildingsEnabled: true });
        return;
      }
      if (Notification.permission === 'denied') {
        alert(t('alert.notifPermissionDenied'));
        checkbox.checked = false;
        return;
      }
      // Permission pas encore demandée : on le fait ici, dans le même geste
      // utilisateur (clic sur la case), comme l'exigent les navigateurs.
      Notification.requestPermission().then((permission) => {
        if (permission === 'granted') {
          saveSettings({ notifyBuildingsEnabled: true });
        } else {
          alert(t('alert.notifPermissionDenied'));
          checkbox.checked = false;
        }
      });
    });

    panel.querySelector('#kc-options-language').addEventListener('change', (e) => {
      saveSettings({ language: e.target.value });
      currentLanguage = e.target.value;
      rebuildAllPanels('kc-options-panel');
    });

    panel.querySelector('#kc-options-close').addEventListener('click', dismissPanels);
  }

  // --- Personnalisation (filtre couleur, favicon, couleurs du chat, fond d'écran) ---

  // Sauvegarde complète dans un seul fichier. Les notes sont facultatives :
  // un fichier de réglages se partage volontiers entre joueurs, pas des notes.
  function exportBackup(includeNotes) {
    flushSettings();
    flushNotesSave();
    const data = {
      foxtoolBackup: 1,
      version: CURRENT_SCRIPT_VERSION,
      exportedAt: new Date().toISOString(),
      settings: loadSettings(),
      recreationalLevels: loadRecreationalLevels(),
      background: loadCustomBackground(),
      watch: loadWatch(),
    };
    if (includeNotes) data.notes = { tabs: notesState.tabs, active: notesState.active };
    downloadJson(data, 'foxtool-sauvegarde');
  }

  function downloadJson(data, filePrefix) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${filePrefix}-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // Accepte la sauvegarde complète et les anciens exports (une entrée par
  // clé de stockage). Tout est vérifié avant d'être enregistré.
  function readBackup(data) {
    if (!data || typeof data !== 'object') return null;
    const isNewFormat = !!data.foxtoolBackup;
    const settings = sanitizeSettings(isNewFormat ? data.settings : parseJson(data[SETTINGS_KEY], {}));
    const levels = sanitizeRecreationalLevels(isNewFormat ? data.recreationalLevels : parseJson(data[RECREATIONAL_LEVELS_KEY], {}));
    const background = isNewFormat ? data.background : data[CUSTOM_BG_KEY];
    return {
      settings,
      levels,
      background: isValidBackground(background) ? background : null,
      watch: sanitizeWatch(data.watch),
      notes: data.notes || data.tabs ? parseNotesState(data.notes || data) : null,
    };
  }

  function importBackupFile(file, onDone) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const backup = readBackup(parseJson(reader.result, null));
      if (!backup) {
        alert(t('alert.importInvalidFile'));
        return;
      }
      const hasSettings = Object.keys(backup.settings).length > 0;
      const hasLevels = Object.keys(backup.levels).length > 0;
      const hasWatch = Object.keys(backup.watch).length > 0;
      if (!hasSettings && !hasLevels && !hasWatch && !backup.background && !backup.notes) {
        alert(t('alert.importNothingFound'));
        return;
      }
      if (hasSettings) saveSettings(backup.settings);
      if (hasLevels) writeDurable(RECREATIONAL_LEVELS_KEY, JSON.stringify({ ...loadRecreationalLevels(), ...backup.levels }));
      if (hasWatch) writeDurable(WATCH_KEY, JSON.stringify({ ...loadWatch(), ...backup.watch }));
      if (backup.background && !saveCustomBackground(backup.background)) alert(t('alert.imageSaveFailed'));
      if (backup.notes) replaceNotes(backup.notes);
      currentLanguage = loadSettings().language;
      applyAllCustomization();
      if (onDone) onDone();
    };
    reader.onerror = () => alert(t('alert.importReadFailed'));
    reader.readAsText(file);
  }

  function createCustomizationPanel() {
    const panel = newPanel('kc-customization-panel');
    const settings = loadSettings();
    const hasCustomBg = !!loadCustomBackground();
    panel.innerHTML = `
      <span id="kc-customization-status" class="kc-panel-title">${t('customization.title')}</span>
      <div id="kc-customization-body">
        <div id="kc-customization-backup-row">
          <button id="kc-customization-export" type="button" class="kc-options-reset-btn">${t('customization.export')}</button>
          <label id="kc-customization-import-label" class="kc-options-reset-btn">
            ${t('customization.import')}
            <input type="file" id="kc-customization-import" accept="application/json" />
          </label>
        </div>
        <label class="kc-options-row" style="margin-top:8px;">
          <input type="checkbox" id="kc-customization-export-notes" checked />
          <span>${t('customization.exportNotes')}</span>
        </label>
        <p class="kc-options-hint">${t('customization.backupHint')}</p>
        <label class="kc-options-row">
          <input type="checkbox" id="kc-customization-color-filter" ${settings.colorFilterEnabled ? 'checked' : ''} />
          <span>${t('customization.colorFilter')}</span>
        </label>
        <div class="kc-options-hue-row">
          <input
            type="range"
            id="kc-customization-hue"
            min="0"
            max="360"
            step="1"
            value="${settings.colorFilterHue}"
            ${settings.colorFilterEnabled ? '' : 'disabled'}
          />
          <span id="kc-customization-hue-value">${settings.colorFilterHue}°</span>
        </div>
        <p class="kc-options-hint">${t('customization.colorFilterHint')}</p>
        <label class="kc-options-row">
          <input type="checkbox" id="kc-customization-favicon" ${settings.faviconEnabled ? 'checked' : ''} />
          <span>${t('customization.favicon')}</span>
        </label>
        <p class="kc-options-hint">${t('customization.faviconHint')}</p>
        <label class="kc-options-row">
          <input type="checkbox" id="kc-customization-xp-button" ${settings.showXpButton ? 'checked' : ''} />
          <span>${t('customization.showXpButton')}</span>
        </label>
        <p class="kc-options-hint">${t('customization.showXpButtonHint')}</p>
        <label class="kc-options-row">
          <input type="checkbox" id="kc-customization-building-overlay" ${settings.hideBuildingOverlay ? 'checked' : ''} />
          <span>${t('customization.hideBuildingOverlay')}</span>
        </label>
        <p class="kc-options-hint">${t('customization.hideBuildingOverlayHint')}</p>
        <label class="kc-options-row">
          <input type="checkbox" id="kc-customization-chat-colors" ${settings.chatColorsEnabled ? 'checked' : ''} />
          <span>${t('customization.chatColors')}</span>
        </label>
        <p class="kc-options-hint">${t('theme.hint')}</p>
        <div id="kc-theme-list">
          ${THEMES.map(
            (theme) => `
              <button type="button" class="kc-theme-btn" data-theme-id="${theme.id}" style="background:${theme.surface};color:${theme.text};border-color:${theme.accent}">
                <span style="background:${theme.accent}"></span>${t(`theme.${theme.id}`)}
              </button>
            `
          ).join('')}
        </div>
        <button id="kc-theme-undo" type="button" class="kc-options-reset-btn" hidden>${t('theme.undo')}</button>
        <div id="kc-theme-code-row">
          <input type="text" id="kc-theme-code" class="kc-field" placeholder="${THEME_CODE_PREFIX}…" aria-label="${t('theme.code')}" spellcheck="false" autocomplete="off" />
          <button id="kc-theme-apply" type="button" class="kc-btn">${t('theme.apply')}</button>
          <button id="kc-theme-copy" type="button" class="kc-btn">${t('theme.copy')}</button>
        </div>
        <p id="kc-theme-status" class="kc-options-hint" role="status"></p>
        <div class="kc-options-chat-colors-grid">
          ${CHAT_COLOR_FIELDS.map(
            (f) => `
              <label class="kc-options-color-row">
                <span>${t(f.labelKey)}</span>
                <span class="kc-options-color-controls">
                  <input
                    type="color"
                    id="kc-customization-chat-${f.id}"
                    data-setting-key="${f.settingKey}"
                    value="${settings[f.settingKey]}"
                    ${settings.chatColorsEnabled ? '' : 'disabled'}
                  />
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="1"
                    class="kc-options-alpha-slider"
                    data-alpha-key="${f.settingKey}Alpha"
                    value="${settings[`${f.settingKey}Alpha`]}"
                    title="${t('common.opacity')}"
                    ${settings.chatColorsEnabled ? '' : 'disabled'}
                  />
                </span>
              </label>
            `
          ).join('')}
        </div>
        <button id="kc-customization-chat-reset" type="button" class="kc-options-reset-btn" ${settings.chatColorsEnabled ? '' : 'disabled'}>
          ${t('customization.resetColors')}
        </button>
        <p class="kc-options-hint">${t('customization.chatColorsHint')}</p>
        <label class="kc-options-row" style="margin-top:14px;">
          <span>${t('customization.customBg')}</span>
        </label>
        <input type="file" id="kc-customization-bg-file" accept="image/*" style="margin-top:8px;width:100%;font-size:11px;color:#C7D0DB;" />
        <button id="kc-customization-bg-remove" type="button" class="kc-options-reset-btn" ${hasCustomBg ? '' : 'disabled'} style="margin-top:8px;">
          ${t('customization.removeImage')}
        </button>
        <p class="kc-options-hint">${t('customization.customBgHint')}</p>
      </div>
      <div id="kc-customization-footer" class="kc-panel-footer">
        <button id="kc-customization-close" type="button" class="kc-btn">${t('common.close')}</button>
      </div>
    `;
    document.body.appendChild(panel);

    panel.querySelector('#kc-customization-export').addEventListener('click', () => {
      exportBackup(panel.querySelector('#kc-customization-export-notes').checked);
    });
    panel.querySelector('#kc-customization-import').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      importBackupFile(file, () => {
        // Langue, menu, cases et couleurs peuvent tous avoir changé : on
        // reconstruit l'interface avec les valeurs restaurées.
        rebuildAllPanels('kc-customization-panel');
      });
    });

    panel.querySelector('#kc-customization-bg-file').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      handleCustomBackgroundFile(file, () => {
        panel.querySelector('#kc-customization-bg-remove').disabled = false;
      });
    });
    panel.querySelector('#kc-customization-bg-remove').addEventListener('click', () => {
      removeCustomBackground();
      applyCustomBackground();
      panel.querySelector('#kc-customization-bg-remove').disabled = true;
      panel.querySelector('#kc-customization-bg-file').value = '';
    });

    const hueInput = panel.querySelector('#kc-customization-hue');
    const hueValueLabel = panel.querySelector('#kc-customization-hue-value');

    panel.querySelector('#kc-customization-color-filter').addEventListener('change', (e) => {
      saveSettings({ colorFilterEnabled: e.target.checked });
      hueInput.disabled = !e.target.checked;
      applyColorFilter();
    });
    hueInput.addEventListener('input', (e) => {
      hueValueLabel.textContent = `${e.target.value}°`;
      saveSettingsSoon({ colorFilterHue: parseInt(e.target.value, 10) });
      applyColorFilter();
    });

    panel.querySelector('#kc-customization-favicon').addEventListener('change', (e) => {
      saveSettings({ faviconEnabled: e.target.checked });
      applyDynamicFavicon(lastKnownLevel);
    });

    panel.querySelector('#kc-customization-xp-button').addEventListener('change', (e) => {
      saveSettings({ showXpButton: e.target.checked });
      applyXpButtonVisibility();
      refreshMenuList(); // l'entrée « Calculateur XP » du menu apparaît quand le bouton est masqué
      if (!e.target.checked) {
        const xpBtn = document.getElementById('kc-xp-toggle');
        if (xpBtn) xpBtn.setAttribute('aria-expanded', 'false');
      }
    });

    panel.querySelector('#kc-customization-building-overlay').addEventListener('change', (e) => {
      saveSettings({ hideBuildingOverlay: e.target.checked });
      applyMapOverlayVisibility();
    });

    const chatColorInputs = panel.querySelectorAll('.kc-options-chat-colors-grid input[data-setting-key]');
    const chatAlphaInputs = panel.querySelectorAll('.kc-options-chat-colors-grid input[data-alpha-key]');
    const chatResetBtn = panel.querySelector('#kc-customization-chat-reset');

    // Remet les champs du panneau d'accord avec les réglages
    const syncColorInputs = () => {
      const current = loadSettings();
      panel.querySelector('#kc-customization-chat-colors').checked = current.chatColorsEnabled;
      chatColorInputs.forEach((input) => {
        input.value = current[input.dataset.settingKey];
        input.disabled = !current.chatColorsEnabled;
      });
      chatAlphaInputs.forEach((input) => {
        input.value = current[input.dataset.alphaKey];
        input.disabled = !current.chatColorsEnabled;
      });
      chatResetBtn.disabled = !current.chatColorsEnabled;
    };

    const themeStatus = panel.querySelector('#kc-theme-status');
    const themeUndo = panel.querySelector('#kc-theme-undo');
    let colorsBeforeTheme = null;
    const setColors = (patch) => {
      saveSettings(patch);
      applyChatColors();
      syncColorInputs();
    };
    const applyTheme = (colors) => {
      const current = loadSettings();
      if (!colorsBeforeTheme) {
        colorsBeforeTheme = { chatColorsEnabled: current.chatColorsEnabled };
        CHAT_COLOR_FIELDS.forEach((f) => {
          colorsBeforeTheme[f.settingKey] = current[f.settingKey];
          colorsBeforeTheme[`${f.settingKey}Alpha`] = current[`${f.settingKey}Alpha`];
        });
      }
      setColors({ ...colors, chatColorsEnabled: true });
      themeUndo.hidden = false;
    };
    panel.querySelector('#kc-theme-list').addEventListener('click', (e) => {
      const btn = e.target.closest('.kc-theme-btn');
      if (!btn) return;
      applyTheme(themeToSettings(THEMES.find((theme) => theme.id === btn.dataset.themeId)));
      themeStatus.textContent = '';
    });
    themeUndo.addEventListener('click', () => {
      setColors(colorsBeforeTheme);
      colorsBeforeTheme = null;
      themeUndo.hidden = true;
      themeStatus.textContent = '';
    });
    panel.querySelector('#kc-theme-apply').addEventListener('click', () => {
      const colors = decodeTheme(panel.querySelector('#kc-theme-code').value);
      if (colors) applyTheme(colors);
      themeStatus.textContent = t(colors ? 'theme.applied' : 'theme.invalid');
    });
    panel.querySelector('#kc-theme-copy').addEventListener('click', () => {
      const field = panel.querySelector('#kc-theme-code');
      field.value = encodeTheme(loadSettings());
      field.select();
      const done = () => (themeStatus.textContent = t('theme.copied'));
      const manual = () => (themeStatus.textContent = t('theme.copyManually'));
      if (navigator.clipboard) navigator.clipboard.writeText(field.value).then(done, manual);
      else manual();
    });

    panel.querySelector('#kc-customization-chat-colors').addEventListener('change', (e) => {
      saveSettings({ chatColorsEnabled: e.target.checked });
      syncColorInputs();
      applyChatColors();
    });
    chatColorInputs.forEach((input) => {
      input.addEventListener('input', (e) => {
        saveSettingsSoon({ [e.target.dataset.settingKey]: e.target.value });
        applyChatColors();
      });
    });
    chatAlphaInputs.forEach((input) => {
      input.addEventListener('input', (e) => {
        saveSettingsSoon({ [e.target.dataset.alphaKey]: parseInt(e.target.value, 10) });
        applyChatColors();
      });
    });
    chatResetBtn.addEventListener('click', () => {
      const defaults = {};
      CHAT_COLOR_FIELDS.forEach((f) => {
        defaults[f.settingKey] = DEFAULT_SETTINGS[f.settingKey];
        defaults[`${f.settingKey}Alpha`] = DEFAULT_SETTINGS[`${f.settingKey}Alpha`];
      });
      setColors(defaults);
    });

    panel.querySelector('#kc-customization-close').addEventListener('click', dismissPanels);
  }

  // --- Statistiques du royaume (API publique SimcoTools) ---

  function getPhaseLabels() {
    return {
      boom: t('realmStats.phaseBoom'),
      expansion: t('realmStats.phaseBoom'),
      normal: t('realmStats.phaseNormal'),
      recession: t('realmStats.phaseRecession'),
    };
  }
  const PHASE_CLASSES = {
    boom: 'kc-phase-boom',
    expansion: 'kc-phase-boom',
    normal: 'kc-phase-normal',
    recession: 'kc-phase-recession',
  };

  function fetchRealmBuildingStats(realmId) {
    return gmFetchJson(`https://api.simcotools.com/v1/realms/${realmId}/stats/buildings?disable_pagination=true`, currentLanguage);
  }

  function fetchRealmPhase(realmId) {
    return gmFetchJson(`https://api.simcotools.com/v1/realms/${realmId}/phases`).then((data) => {
      // ranges est trié du plus récent au plus ancien : ranges[0] est la
      // période en cours, celle qui contient la date d'aujourd'hui.
      if (Array.isArray(data.ranges) && data.ranges.length > 0) return data.ranges[0].phase;
      return null;
    });
  }

  const realmStatsState = { buildings: [], totalBuildings: 0, phase: null, search: '', sort: 'count_desc' };

  function renderRealmStatsList() {
    const list = document.getElementById('kc-realmstats-list');
    if (!list) return;
    const search = realmStatsState.search.trim().toLowerCase();
    let items = realmStatsState.buildings.filter((b) => b.name.toLowerCase().includes(search));

    const sorters = {
      count_desc: (a, b) => b.count - a.count,
      count_asc: (a, b) => a.count - b.count,
      name_asc: (a, b) => a.name.localeCompare(b.name),
      name_desc: (a, b) => b.name.localeCompare(a.name),
    };
    items = items.slice().sort(sorters[realmStatsState.sort] || sorters.count_desc);

    if (items.length === 0) {
      list.innerHTML = `<p id="kc-realmstats-empty" class="kc-empty">${t('realmStats.noMatch')}</p>`;
      return;
    }
    const maxCount = Math.max(...items.map((b) => b.count), 1);
    list.innerHTML = items
      .map((b) => {
        const pct = (b.count / maxCount) * 100;
        const proportionPct = (b.proportion * 100).toFixed(1);
        return `
          <div class="kc-realmstats-row">
            <div class="kc-realmstats-row-top">
              <span class="kc-realmstats-row-name">${escapeHtml(b.name)}</span>
              <span class="kc-realmstats-row-value">${proportionPct}% (${b.count.toLocaleString(localeTag())})</span>
            </div>
            <div class="kc-realmstats-bar-track">
              <div class="kc-realmstats-bar-fill" style="width:${pct.toFixed(1)}%"></div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderRealmStatsSummary() {
    const totalEl = document.getElementById('kc-realmstats-total');
    const phaseEl = document.getElementById('kc-realmstats-phase');
    if (totalEl) {
      totalEl.innerHTML = t('realmStats.total', { count: `<strong>${realmStatsState.totalBuildings.toLocaleString(localeTag())}</strong>` });
    }
    if (phaseEl) {
      if (realmStatsState.phase) {
        const key = realmStatsState.phase.toLowerCase();
        const phaseLabels = getPhaseLabels();
        phaseEl.textContent = phaseLabels[key] || realmStatsState.phase;
        phaseEl.className = `kc-phase-badge ${PHASE_CLASSES[key] || 'kc-phase-normal'}`;
        phaseEl.style.display = '';
      } else {
        phaseEl.style.display = 'none';
      }
    }
  }

  let realmStatsRefreshInFlight = false;

  function refreshRealmStats() {
    if (realmStatsRefreshInFlight) return; // un rafraîchissement est déjà en cours, on ignore ce nouveau clic
    const list = document.getElementById('kc-realmstats-list');
    if (list) list.innerHTML = `<p id="kc-realmstats-empty" class="kc-empty">${t('common.loading')}</p>`;
    if (currentRealmId == null) {
      if (list) list.innerHTML = `<p id="kc-realmstats-empty" class="kc-empty">${t('common.waitingGameData')}</p>`;
      return;
    }
    realmStatsRefreshInFlight = true;
    Promise.all([fetchRealmBuildingStats(currentRealmId), fetchRealmPhase(currentRealmId)])
      .then(([buildingStats, phase]) => {
        realmStatsState.buildings = buildingStats.buildings || [];
        realmStatsState.totalBuildings = buildingStats.total_buildings ?? buildingStats.totalBuildings ?? 0;
        realmStatsState.phase = phase;
        rememberPhase(currentRealmId, phase);
        renderRealmStatsSummary();
        renderRealmStatsList();
      })
      .catch((err) => {
        console.error('[FoxTool] Échec du chargement des statistiques du royaume :', err);
        if (list) list.innerHTML = `<p id="kc-realmstats-empty" class="kc-empty">${t('common.loadFailed')}</p>`;
      })
      .finally(() => {
        realmStatsRefreshInFlight = false;
      });
  }

  function createRealmStatsPanel() {
    const panel = newPanel('kc-realmstats-panel');
    panel.innerHTML = `
      <span id="kc-realmstats-status" class="kc-panel-title">${t('realmStats.title')}</span>
      <div id="kc-realmstats-summary">
        <span id="kc-realmstats-total">—</span>
        <span id="kc-realmstats-phase" class="kc-phase-badge kc-phase-normal" style="display:none"></span>
      </div>
      <div id="kc-realmstats-controls" class="kc-panel-controls">
        <input type="text" id="kc-realmstats-search" class="kc-field" placeholder="${t('realmStats.searchPlaceholder')}" />
        <select id="kc-realmstats-sort" class="kc-field">
          <option value="count_desc">${t('realmStats.sortCountDesc')}</option>
          <option value="count_asc">${t('realmStats.sortCountAsc')}</option>
          <option value="name_asc">${t('realmStats.sortNameAsc')}</option>
          <option value="name_desc">${t('realmStats.sortNameDesc')}</option>
        </select>
      </div>
      <div id="kc-realmstats-list">
        <p id="kc-realmstats-empty" class="kc-empty">${t('realmStats.openToLoad')}</p>
      </div>
      <div id="kc-realmstats-footer" class="kc-panel-footer">
        <button id="kc-realmstats-refresh" type="button" class="kc-btn">${t('common.refresh')}</button>
        <button id="kc-realmstats-close" type="button" class="kc-btn">${t('common.close')}</button>
      </div>
    `;
    document.body.appendChild(panel);

    panel.querySelector('#kc-realmstats-search').value = realmStatsState.search;
    panel.querySelector('#kc-realmstats-sort').value = realmStatsState.sort;
    panel.querySelector('#kc-realmstats-search').addEventListener('input', (e) => {
      realmStatsState.search = e.target.value;
      renderRealmStatsList();
    });
    panel.querySelector('#kc-realmstats-sort').addEventListener('change', (e) => {
      realmStatsState.sort = e.target.value;
      renderRealmStatsList();
    });
    panel.querySelector('#kc-realmstats-refresh').addEventListener('click', () => refreshRealmStats());
    panel.querySelector('#kc-realmstats-close').addEventListener('click', dismissPanels);
  }

  // --- Saisons (données statiques, confirmées via l'encyclopédie du jeu) ---

  function renderSeasonCard(season) {
    const realmId = currentRealmId == null ? 0 : currentRealmId;
    const url = localizedUrl('https://www.simcompanies.com', `encyclopedia/${realmId}/${season.slug}/${season.key}/`);
    const dates = season.datesKey ? t(season.datesKey) : '';
    return `
      <a class="kc-season-card" href="${url}" target="_blank" rel="noopener noreferrer">
        <span class="kc-season-emoji">${season.emoji}</span>
        <div class="kc-season-info">
          <span class="kc-season-name">${t(season.nameKey)}</span>
          ${dates ? `<span class="kc-season-dates">${dates}</span>` : ''}
        </div>
      </a>
    `;
  }

  function createSeasonsPanel() {
    const panel = newPanel('kc-seasons-panel');
    panel.innerHTML = `
      <span id="kc-seasons-status" class="kc-panel-title">${t('seasons.title')}</span>
      <div id="kc-seasons-body">
        <p class="kc-options-hint">${t('seasons.yearHint')}</p>
        <p class="kc-seasons-group-title">${t('seasons.production')}</p>
        ${SEASONS_DATA.production.map(renderSeasonCard).join('')}
        <p class="kc-seasons-group-title">${t('seasons.retail')}</p>
        ${SEASONS_DATA.retail.map(renderSeasonCard).join('')}
      </div>
      <div id="kc-seasons-footer" class="kc-panel-footer">
        <button id="kc-seasons-close" type="button" class="kc-btn">${t('common.close')}</button>
      </div>
    `;
    document.body.appendChild(panel);
    panel.querySelector('#kc-seasons-close').addEventListener('click', dismissPanels);
  }

  // --- Modérateurs (données statiques) ---

  function renderModeratorRow(mod) {
    return `
      <a class="kc-moderator-row" href="${mod.url}" target="_blank" rel="noopener noreferrer">
        <span class="kc-moderator-name">${mod.name}</span>
        <span class="kc-moderator-sub">${t('moderators.viewProfile')}</span>
      </a>
    `;
  }

  function createModeratorsPanel() {
    const panel = newPanel('kc-moderators-panel');
    panel.innerHTML = `
      <span id="kc-moderators-status" class="kc-panel-title">${t('moderators.title')}</span>
      <div id="kc-moderators-body">
        ${MODERATORS_DATA.map(renderModeratorRow).join('')}
      </div>
      <div id="kc-moderators-footer" class="kc-panel-footer">
        <button id="kc-moderators-close" type="button" class="kc-btn">${t('common.close')}</button>
      </div>
    `;
    document.body.appendChild(panel);
    panel.querySelector('#kc-moderators-close').addEventListener('click', dismissPanels);
  }

  // --- Outils externes (liens communautaires) ---

  function renderExternalToolRow(tool) {
    return `
      <a class="kc-moderator-row" href="${tool.url}" target="_blank" rel="noopener noreferrer">
        <span class="kc-moderator-name">${tool.name}</span>
        <span class="kc-moderator-sub">${tool.url.replace(/^https?:\/\//, '')}</span>
      </a>
    `;
  }

  function createExternalToolsPanel() {
    const panel = newPanel('kc-externaltools-panel');
    panel.innerHTML = `
      <span id="kc-externaltools-status" class="kc-panel-title">${t('externalTools.title')}</span>
      <div id="kc-externaltools-body">
        ${EXTERNAL_TOOLS_DATA.map(renderExternalToolRow).join('')}
      </div>
      <div id="kc-externaltools-footer" class="kc-panel-footer">
        <button id="kc-externaltools-close" type="button" class="kc-btn">${t('common.close')}</button>
      </div>
    `;
    document.body.appendChild(panel);
    panel.querySelector('#kc-externaltools-close').addEventListener('click', dismissPanels);
  }

  // --- Gestion commune : ouverture exclusive des panneaux ---

  // Chaque panneau n'est construit qu'à sa première ouverture : rien à créer
  // au chargement du jeu pour des outils qu'on n'ouvrira peut-être pas.
  const PANEL_FACTORIES = {
    'kc-menu-panel': createMenu,
    'kc-home-panel': createHomePanel,
    'kc-xp-panel': createXpPanel,
    'kc-moderators-panel': createModeratorsPanel,
    'kc-externaltools-panel': createExternalToolsPanel,
    'kc-events-panel': createEventsPanel,
    'kc-buildings-panel': createBuildingsPanel,
    'kc-realmstats-panel': createRealmStatsPanel,
    'kc-seasons-panel': createSeasonsPanel,
    'kc-prices-panel': createPricesPanel,
    'kc-margin-panel': createMarginPanel,
    'kc-notes-panel': createNotesPanel,
    'kc-customization-panel': createCustomizationPanel,
    'kc-options-panel': createOptionsPanel,
    'kc-changelog-panel': createChangelogPanel,
  };
  const OVERLAY_PANEL_IDS = Object.keys(PANEL_FACTORIES);

  function isMenuOpen() {
    return !!document.getElementById('kc-menu-panel')?.classList.contains('kc-open');
  }

  // Met le renard et la liste d'accord avec le panneau ouvert (null = aucun).
  function syncMenu(openToolId) {
    const open = isMenuOpen();
    const menuBtn = document.getElementById('kc-menu-btn');
    menuBtn?.classList.toggle('kc-open', open);
    menuBtn?.setAttribute('aria-expanded', String(open));
    document.getElementById('kc-menu-panel')?.classList.toggle('kc-rail', open && !!openToolId);
    document.querySelectorAll('#kc-menu-list button[data-panel]').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.panel === openToolId));
    });
    hideMenuTip();
  }

  function closeAllPanels({ keepMenu = false } = {}) {
    OVERLAY_PANEL_IDS.forEach((id) => {
      if (!keepMenu || id !== 'kc-menu-panel') document.getElementById(id)?.classList.remove('kc-open');
    });
    document.getElementById('kc-xp-toggle')?.setAttribute('aria-expanded', 'false');
    syncMenu(null);
  }

  // Fermeture demandée par le joueur (bouton Fermer, Échap) : au clavier, on
  // le ramène sur le bouton du menu plutôt que de perdre sa position.
  function dismissPanels() {
    const hadFocus = !!document.activeElement?.closest('.kc-panel');
    closeAllPanels();
    if (hadFocus) document.getElementById('kc-menu-btn')?.focus({ preventScroll: true });
  }

  // Ouvre le panneau, ou le ferme s'il l'était déjà. Renvoie true s'il est ouvert.
  // Un outil choisi dans la liste s'ouvre à côté d'elle ; le refermer la rouvre en entier.
  function openPanel(id) {
    if (!document.getElementById(id)) PANEL_FACTORIES[id]();
    const el = document.getElementById(id);
    const willOpen = !el.classList.contains('kc-open');
    const keepMenu = id !== 'kc-menu-panel' && isMenuOpen();
    closeAllPanels({ keepMenu });
    if (willOpen) {
      el.classList.toggle('kc-beside', keepMenu);
      el.classList.add('kc-open');
      syncMenu(id === 'kc-menu-panel' ? null : id);
      el.focus({ preventScroll: true });
    }
    return willOpen;
  }

  // Même technique que le masquage du bandeau des bâtiments (règle CSS
  // !important dans une balise <style> dédiée) : elle s'applique au bouton
  // quel que soit le moment où il est (re)créé, et ne dépend pas d'un style
  // en ligne que d'autres CSS de la page pourraient contrecarrer.
  function applyXpButtonVisibility() {
    let styleEl = document.getElementById('kc-xp-visibility-style');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'kc-xp-visibility-style';
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = loadSettings().showXpButton ? '' : '#kc-xp-toggle { display: none !important; }';
    const btn = document.getElementById('kc-xp-toggle');
    if (btn) btn.style.display = '';
  }

  function createXpToggleButton() {
    const btn = document.createElement('button');
    btn.id = 'kc-xp-toggle';
    btn.type = 'button';
    btn.textContent = 'XP';
    btn.setAttribute('aria-label', t('xp.openAria'));
    btn.setAttribute('aria-expanded', 'false');
    document.body.appendChild(btn);
    applyXpButtonVisibility();

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = openPanel('kc-xp-panel');
      btn.setAttribute('aria-expanded', String(isOpen));
      if (isOpen) refreshXpData();
    });
  }

  // --- Repositionnement dynamique du bouton XP sous le badge de niveau du jeu ---
  //
  // On ne se fie jamais à une classe CSS générée par leur framework (elle
  // peut changer à chaque mise à jour du jeu) : on repère l'élément par le
  // texte qu'il affiche ("Lv. 50 (84%)"), ce qui est bien plus stable.

  const LEVEL_BADGE_REGEX = /Lv\.?\s*\d+\s*\(\s*\d+\s*%\s*\)/;

  function findLevelBadgeElement() {
    // On descend uniquement dans les éléments qui contiennent le texte, au
    // lieu de relire celui de toute la page. La barre du haut est essayée
    // d'abord : un joueur peut écrire « Lv. 5 (10%) » dans le chat.
    const roots = [document.querySelector('.navbar-fixed-top'), document.getElementById('root'), document.body];
    for (const root of roots) {
      if (!root || !LEVEL_BADGE_REGEX.test(root.textContent)) continue;
      let el = root;
      let child = el;
      while (child) {
        el = child;
        child = Array.from(el.children).find((c) => LEVEL_BADGE_REGEX.test(c.textContent));
      }
      return el;
    }
    return null;
  }

  function positionXpToggleButton() {
    const btn = document.getElementById('kc-xp-toggle');
    if (!btn) return false;
    const badge = findLevelBadgeElement();
    if (!badge) return false; // le badge n'est pas encore rendu : on garde la position par défaut
    const badgeRect = badge.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    const centeredLeft = badgeRect.left + badgeRect.width / 2 - btnRect.width / 2;
    btn.style.top = `${Math.round(badgeRect.bottom + 8)}px`;
    btn.style.left = `${Math.round(centeredLeft)}px`;
    btn.style.right = 'auto';
    return true;
  }

  // --- Bouton + menu déroulant persistant ---

  const FOX_ICON =
    '<svg viewBox="0 0 32 32" fill="currentColor" aria-hidden="true"><path d="M3 4l8 6h10l8-6-1 14-12 11L4 18z"/><path d="M9 17l4 2-3 1zM23 17l-4 2 3 1z" fill="#0D0F13"/></svg>';
  const MENU_ICONS = {
    home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
    moderators: 'M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z',
    'external-tools': 'M14 5h5v5M19 5l-8 8M17 14v5H5V7h5',
    'market-events': 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
    buildings: 'M4 21V10l6-4v15M10 21h10V11l-10-3M14 14h2M14 17h2',
    xp: 'M12 20V5M6 11l6-6 6 6',
    'realm-stats': 'M5 20v-7M12 20V5M19 20v-10',
    seasons: 'M12 3v18M3 12h18M6 6l12 12M18 6L6 18',
    'market-prices': 'M4 17l5-6 4 3 7-9M15 5h5v5',
    margin: 'M5 19L19 5M7.5 5.5a2 2 0 100 4 2 2 0 000-4zM16.5 14.5a2 2 0 100 4 2 2 0 000-4z',
    notes: 'M6 3h9l4 4v14H6zM9 11h7M9 15h7',
    calculator: 'M6 3h12v18H6zM9 7h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01',
    customization: 'M12 3a9 9 0 100 18c2 0 2-2 1-3s0-3 2-3h3c2 0 3-2 3-4 0-5-4-8-9-8zM8 10h.01M12 7h.01M16 10h.01',
    options: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4',
    changelog: 'M12 3l2.5 6.500L21 12l-6.500 2.500L12 21l-2.500-6.500L3 12l6.500-2.500z',
  };

  function fillMenuList(list) {
    list.innerHTML = '';
    getMenuItems().forEach((item) => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('aria-label', item.label);
      if (item.panelId) {
        btn.dataset.panel = item.panelId;
        btn.setAttribute('aria-pressed', 'false');
      }
      const hint = { home: '<span id="kc-menu-phase"></span>', buildings: '<span id="kc-menu-ready" class="kc-menu-hint"></span>' }[item.id] || '';
      btn.innerHTML = `<span class="kc-menu-label">${escapeHtml(item.label)}</span>${hint}<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${MENU_ICONS[item.id]}"/></svg>`;
      btn.addEventListener('click', () => item.onSelect());
      btn.addEventListener('mouseenter', () => showMenuTip(btn, item.label));
      btn.addEventListener('mouseleave', hideMenuTip);
      btn.addEventListener('focus', () => showMenuTip(btn, item.label));
      btn.addEventListener('blur', hideMenuTip);
      li.appendChild(btn);
      list.appendChild(li);
    });
    renderMenuPhase();
    renderMenuReady();
  }

  function refreshMenuList() {
    const list = document.getElementById('kc-menu-list');
    if (!list) return;
    fillMenuList(list);
    syncMenu(document.querySelector('.kc-panel.kc-open:not(#kc-menu-panel)')?.id || null);
  }

  // Nom de l'outil au survol, quand la liste est réduite à ses icônes. Hors de
  // la liste, qui défile sur les petits écrans et le couperait.
  function showMenuTip(btn, label) {
    if (!document.getElementById('kc-menu-panel')?.classList.contains('kc-rail')) return;
    hideMenuTip();
    const tip = document.createElement('div');
    tip.id = 'kc-menu-tip';
    tip.setAttribute('aria-hidden', 'true');
    tip.textContent = label;
    tip.style.top = `${Math.round(btn.getBoundingClientRect().top + 3)}px`;
    document.body.appendChild(tip);
  }

  function hideMenuTip() {
    document.getElementById('kc-menu-tip')?.remove();
  }

  // Bâtiments à relancer : point sur le renard replié, nombre dans la liste.
  function renderMenuReady() {
    const count = currentRealmId == null ? 0 : nextBuilding()?.ready.length || 0;
    const text = count === 0 ? '' : t(count > 1 ? 'menu.readyMany' : 'menu.readyOne', { count });
    const btn = document.getElementById('kc-menu-btn');
    btn?.classList.toggle('kc-has-ready', count > 0);
    btn?.setAttribute('aria-label', t('menu.openAria') + (text ? ` (${t('menu.buildings')} : ${text})` : ''));
    const hint = document.getElementById('kc-menu-ready');
    if (hint) hint.textContent = text;
  }

  function createMenu() {
    const btn = document.createElement('button');
    btn.id = 'kc-menu-btn';
    btn.type = 'button';
    btn.innerHTML = FOX_ICON;
    btn.title = 'FoxTool';
    btn.setAttribute('aria-expanded', 'false');

    const panel = newPanel('kc-menu-panel');
    panel.innerHTML = '<ul id="kc-menu-list"></ul>';
    document.body.appendChild(btn);
    document.body.appendChild(panel);
    fillMenuList(panel.querySelector('#kc-menu-list'));

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      openPanel('kc-menu-panel');
    });
  }

  // Fermeture commune : clic en dehors de tout panneau/bouton, ou touche Échap
  document.addEventListener('click', (e) => {
    // Si le bouton cliqué a été retiré de la page par son propre gestionnaire
    // (ex. onglet du bloc-notes, dont la barre est reconstruite au clic),
    // contains() ne le retrouve plus dans le panneau : ce n'est pas un clic
    // « en dehors », on ne ferme rien.
    if (e.target instanceof Node && !e.target.isConnected) return;
    if (e.target instanceof Element && e.target.closest('#kc-calc')) return; // fenêtre flottante : ne ferme pas les panneaux
    const isInsideOverlay = OVERLAY_PANEL_IDS.some((id) => document.getElementById(id)?.contains(e.target));
    const isTriggerBtn = ['kc-menu-btn', 'kc-xp-toggle'].some((id) => document.getElementById(id) === e.target || document.getElementById(id)?.contains(e.target));
    if (!isInsideOverlay && !isTriggerBtn) closeAllPanels();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') dismissPanels();
  });

  // Changement de langue ou import : plus simple et plus sûr de tout retirer
  // et reconstruire que de mettre à jour chaque texte un par un.
  function rebuildAllPanels(panelToOpen) {
    flushNotesSave(); // une frappe en cours ne doit pas disparaître avec son panneau
    setPicking(false);
    const menuWasOpen = isMenuOpen();
    [...OVERLAY_PANEL_IDS, 'kc-menu-btn', 'kc-xp-toggle', 'kc-calc', 'kc-next'].forEach((id) => document.getElementById(id)?.remove());
    createMenu();
    createXpToggleButton();
    positionXpToggleButton();
    if (calcUi.open) createCalcWidget();
    renderNextBuilding();
    if (menuWasOpen) openPanel('kc-menu-panel');
    openPanel(panelToOpen);
  }

  currentLanguage = loadSettings().language;
  injectStyle();

  // Deux copies installées (l'ancien nom et le nouveau, par exemple) se
  // gênent : boutons en double, réglages sans effet. La seconde s'arrête et
  // prévient. Tampermonkey isole chaque script, seule la page permet de le voir.
  if (document.getElementById('kc-menu-btn')) {
    showToast('duplicate.title', 'duplicate.text');
    return;
  }
  setTimeout(() => {
    if (document.querySelectorAll('#kc-menu-btn').length > 1) showToast('duplicate.title', 'duplicate.text');
  }, 4000);
  window.addEventListener('pagehide', () => {
    flushSettings();
    flushNotesSave();
  });

  createMenu();
  createXpToggleButton();
  applyAllCustomization();
  if (calcUi.open) createCalcWidget();
  const WELCOME_SHOWN_KEY = 'kc_welcome_shown_v1';
  if (!readDurable(WELCOME_SHOWN_KEY)) {
    showToast('toast.title', 'toast.text');
    writeDurable(WELCOME_SHOWN_KEY, '1');
  }
  refreshXpData();
  setInterval(refreshXpData, XP_POLL_INTERVAL_MS);

  // Le badge de niveau du jeu peut mettre un moment à s'afficher : on
  // retente chaque seconde (30 s au plus), puis une fois la page stabilisée.
  let badgeAttempts = 0;
  (function placeXpButton() {
    badgeAttempts += 1;
    if (positionXpToggleButton()) setTimeout(positionXpToggleButton, 3000);
    else if (badgeAttempts < 30) setTimeout(placeXpButton, 1000);
  })();
  window.addEventListener('resize', positionXpToggleButton);

  // Vérifie l'URL/le DOM toutes les 2s pour la page Bourse — aucun appel
  // réseau tant que la ressource affichée ne change pas.
  // En pause quand l'onglet est caché : personne ne regarde ces badges.
  const whenVisible = (check) => () => {
    if (!document.hidden) check();
  };
  setInterval(whenVisible(checkMarketPage), 2000);
  checkMarketPage();

  // Même principe pour les contrats entrants (VWAP par contrat).
  setInterval(whenVisible(checkIncomingContractsPage), 2000);
  checkIncomingContractsPage();

  // Sondage de la carte (toutes les 15s, lecture DOM uniquement, aucun
  // appel réseau) : alimente à la fois le panneau "Bâtiments" (si ouvert)
  // et les notifications de fin de construction/production (si activées).
  function pollMapOverview() {
    const overview = computeBuildingOverview();
    if (loadSettings().notifyBuildingsEnabled) checkBuildingNotifications(overview);
    if (overview) trackBuildings(overview);
    renderNextBuilding();
    checkReminders();
    if (!overview) return; // pas sur la carte
    buildingsState.buildings = overview;
    const panel = document.getElementById('kc-buildings-panel');
    if (panel && panel.classList.contains('kc-open')) renderBuildingsList();
  }
  setInterval(pollMapOverview, 15000);
  pollMapOverview();
  setInterval(pollMarketWatch, 60 * 1000);
})();
