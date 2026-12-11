import AppConfig from '../models/AppConfig.js';

// Single source of truth for all configurable business constants.
// Each entry defines the key, its hardcoded default, and metadata for the admin UI.
export const CONFIG_SCHEMA = [
  // ── ALLGEMEIN ────────────────────────────────────────────────────────────
  {
    key: 'TAX_RATE', value: 0.19,
    label: 'Mehrwertsteuersatz', unit: '%', type: 'percent', section: 'shared', order: 1,
    description: 'MwSt auf Nettobeträge (0.19 = 19 %)',
    note: 'Erfordert Serverneustart nach Änderung',
  },
  {
    key: 'LABOR_RATE_KK', value: 69.5,
    label: 'Stundensatz Kassenkunde', unit: '€/h', type: 'euro', section: 'shared', order: 2,
    description: 'Stundensatz für Kassenpatienten (KK)',
  },
  {
    key: 'LABOR_RATE_SZ', value: 69.5,
    label: 'Stundensatz Selbstzahler', unit: '€/h', type: 'euro', section: 'shared', order: 3,
    description: 'Stundensatz für Selbstzahler (SZ)',
  },
  {
    key: 'MAX_MATERIAL_DISCOUNT', value: 0.09,
    label: 'Max. Materialrabatt', unit: '%', type: 'percent', section: 'shared', order: 4,
    description: 'Maximaler Rabatt auf Materialkosten (0.09 = 9 %)',
  },
  {
    key: 'OFFER_VALIDITY_WEEKS', value: 8,
    label: 'Angebotsgültigkeit', unit: 'Wochen', type: 'integer', section: 'shared', order: 5,
    description: 'Gültigkeitsdauer eines Angebots ab Angebotsdatum',
  },
  {
    key: 'KK_PAYMENT_THRESHOLD', value: 2000,
    label: 'KK Zahlungsschwelle', unit: '€', type: 'euro', section: 'shared', order: 6,
    description: 'Betrag ab dem andere Zahlungsbedingungen für KK gelten',
  },

  // ── ARBEITSZEIT & FAHRT ──────────────────────────────────────────────────
  {
    key: 'KM_RATE', value: 0.35,
    label: 'Kilometerpauschale', unit: '€/km', type: 'euro', section: 'fahrt', order: 1,
    description: 'Kosten pro Kilometer (Hin- und Rückfahrt)',
  },
  {
    key: 'FAHRZEUGBEREITSTELLUNG', value: 80.0,
    label: 'Fahrzeugbereitstellung', unit: '€/Tag', type: 'euro', section: 'fahrt', order: 2,
    description: 'Tagesrate für Fahrzeugbereitstellung',
  },
  {
    key: 'WERKZEUG', value: 7.5,
    label: 'Maschinen & Werkzeuge', unit: '€/Tag', type: 'euro', section: 'fahrt', order: 3,
    description: 'Tagesrate: Bereitstellung und Vorhaltung Maschinen & Werkzeuge',
  },
  {
    key: 'BERAEUMUNG', value: 4.5,
    label: 'Beräumung der Baustelle', unit: '€/Tag', type: 'euro', section: 'fahrt', order: 4,
    description: 'Tagesrate: Beräumung der Baustelle',
  },

  // ── BU – BADUMBAU ────────────────────────────────────────────────────────
  {
    key: 'BU_FLOOR_PANEL_SIZE_M2', value: 0.3,
    label: 'Bodenpaneel Fläche', unit: 'm²', type: 'number', section: 'bu', order: 1,
    description: 'Fläche eines einzelnen Bodenpaneels (V5FB02)',
  },
  {
    key: 'BU_WV_STANDARD_DISCOUNT', value: 0.10,
    label: 'Nachlass Standard-Wandpaneele', unit: '%', type: 'percent', section: 'bu', order: 10,
    description: 'Badolux-Nachlass auf die sechs Keramico-Standard-Dekore WP001–WP006 (0.10 = −10 %, 129 € → 116,10 €). Nicht auf Sonder-Dekor WP007. 0 = kein Nachlass.',
  },
  {
    key: 'BU_FLOOR_PACK_SIZE_M2_STANDARD', value: 1.49,
    label: 'Standard-Boden Paketgröße', unit: 'm²', type: 'number', section: 'bu', order: 7,
    description: 'Fläche eines Pakets Badolux-Hydroträgerplatte (BP001–BP005). Laut Lieferantenblatt 1,49 m² pro Paket.',
  },
  {
    key: 'BU_FLOOR_WASTE_FACTOR', value: 1.15,
    label: 'Verschnittfaktor Boden', unit: '', type: 'number', section: 'bu', order: 2,
    description: 'Aufschlag für Verschnitt bei Bodenpaneelen (1.15 = +15 %)',
  },
  {
    key: 'BU_FLOOR_ADHESIVE_COVERAGE', value: 0.6,
    label: 'Kleber Abdeckung', unit: 'm²/Pack', type: 'number', section: 'bu', order: 3,
    description: 'Fläche die ein Kleberpack (R_4260602) abdeckt',
  },
  {
    key: 'BU_STELZLAGER_DEFAULT_QTY', value: 8,
    label: 'Stelzlager Standardmenge', unit: 'Stk', type: 'integer', section: 'bu', order: 4,
    description: 'Standard-Anzahl Stelzlager (PLA5282) bei Duschwanne (nicht bei Badolux-Duschwannen: dort Unterbau, siehe unten)',
  },
  {
    key: 'BU_BADOLUX_XPS_QTY', value: 2,
    label: 'Badolux-Unterbau Hartschaumplatten', unit: 'Stk', type: 'integer', section: 'bu', order: 6,
    description: 'Hartschaumplatten (XPS-KF300-20) je Badolux-Duschwanne — Unterbau statt Stelzlager (Geschäftsleitung 11.12.2026). 0 = nicht berechnet, der Angebotscheck meldet dann „Unterbau fehlt“.',
  },
  {
    key: 'BU_BADOLUX_FOAM_QTY', value: 4,
    label: 'Badolux-Unterbau 2K-Schaum', unit: 'Stk', type: 'integer', section: 'bu', order: 8,
    description: 'Dosen 2K-Schaum (SOUDAL-2K-400) je Badolux-Duschwanne — Unterbau statt Stelzlager (Geschäftsleitung 11.12.2026). 0 = nicht berechnet, der Angebotscheck meldet dann „Unterbau fehlt“.',
  },
  {
    key: 'BU_BADOLUX_DISCOUNT', value: 0.25,
    label: 'Badolux Rabatt', unit: '%', type: 'percent', section: 'bu', order: 5,
    description: 'Rabatt auf Badolux-Duschwannen (0.25 = 25 %, laut Händler-Preisliste). Wird auf den Listenpreis angewandt; verändert die DB nicht.',
  },
  // ── BWT – BADEWANNENTÜR ──────────────────────────────────────────────────
  {
    key: 'LABOR_RATE_BWT', value: 79.5,
    label: 'Stundensatz BWT', unit: '€/h', type: 'euro', section: 'bwt', order: 1,
    description: 'Stundensatz für Badewannentür-Montage',
  },
  {
    key: 'BWT_KM_FREE_THRESHOLD', value: 0,
    label: 'Freikilometer BWT', unit: 'km', type: 'integer', section: 'bwt', order: 2,
    description: 'Rundtrip-km-Schwelle – nur km darüber werden berechnet',
  },
  {
    key: 'BWT_TRAVEL_TIME_FREE_HOURS', value: 0,
    label: 'Freie Reisezeit BWT', unit: 'h', type: 'number', section: 'bwt', order: 3,
    description: 'Reisestunden die nicht berechnet werden (Freigrenze)',
  },
  {
    key: 'BWT_WORKER_COUNT', value: 1,
    label: 'Mitarbeiter BWT', unit: 'Pers.', type: 'integer', section: 'bwt', order: 4,
    description: 'Anzahl Monteure bei einem BWT-Einsatz',
  },
  {
    key: 'BWT_LIEFERKOSTEN', value: 59.0,
    label: 'Lieferkosten Badewannentür', unit: '€', type: 'euro', section: 'bwt', order: 5,
    description: 'Lieferkosten je Badewannentür (Position 140322)',
  },

  // ── HL – HANDLÄUFE ───────────────────────────────────────────────────────
  {
    key: 'HL_LIEFERKOSTEN', value: 95.0,
    label: 'Lieferkosten Handläufe', unit: '€', type: 'euro', section: 'hl', order: 1,
    description: 'Pauschale Speditionskosten für lange Rohre je Handläufe-Angebot',
  },

  // ── AH – ALLTAGSHILFE ────────────────────────────────────────────────────
  {
    key: 'ENTLASTUNGSBETRAG_MONAT', value: 131,
    label: 'Entlastungsbetrag § 45b SGB XI', unit: '€/Monat', type: 'euro', section: 'ah', order: 1,
    description: 'Monatlicher Entlastungsbetrag ab Pflegegrad 1, den die Pflegekasse für zweckgebundene Angebote übernimmt',
  },
  {
    key: 'VERHINDERUNGSPFLEGE_JAHR', value: 2418,
    label: 'Verhinderungspflege § 39 SGB XI', unit: '€/Jahr', type: 'euro', section: 'ah', order: 2,
    description: 'Jahresbudget ab Pflegegrad 2 (1.612 € + 806 € aus Kurzzeitpflege), das anteilig auf den Eigenanteil angerechnet werden kann',
  },
  {
    key: 'PFLEGESACHLEISTUNG_UMWIDMUNG_MAX_PCT', value: 40,
    label: 'Pflegesachleistungen-Umwidmung § 45a Abs. 4', unit: '%', type: 'integer', section: 'ah', order: 3,
    description: 'Maximaler Anteil ungenutzter Pflegesachleistungen, der dauerhaft in den Entlastungsbetrag umgewidmet werden kann',
  },
  {
    key: 'STEUERABSETZ_PCT', value: 20,
    label: 'Steuerliche Absetzbarkeit § 35a EStG', unit: '%', type: 'integer', section: 'ah', order: 4,
    description: 'Anteil der selbst getragenen Kosten, den der Kunde über die Steuererklärung absetzen kann (informativ, keine Auswirkung auf die Rechnung)',
  },
  {
    key: 'STEUERABSETZ_CAP_JAHR', value: 4000,
    label: 'Steuerabsetzbarkeit Deckel', unit: '€/Jahr', type: 'euro', section: 'ah', order: 5,
    description: 'Maximale jährliche Steuerermäßigung nach § 35a EStG',
  },

  // ── ZUSCHÜSSE & BONI ─────────────────────────────────────────────────────
  {
    key: 'SUBSIDY_AMOUNT_4180', value: 4180,
    label: 'Wohnumfeld-Zuschuss (1 Person)', unit: '€', type: 'euro', section: 'zuschuss', order: 1,
    description: 'KK-Zuschuss nach § 40 SGB XI – eine Person mit Pflegegrad',
  },
  {
    key: 'SUBSIDY_AMOUNT_8360', value: 8360,
    label: 'Wohnumfeld-Zuschuss (2 Personen)', unit: '€', type: 'euro', section: 'zuschuss', order: 2,
    description: 'KK-Zuschuss – zwei Personen mit Pflegegrad',
  },
  // Neukundenbonus: new offers snapshot both values into payload.pricingRules
  // (bonusNeuGross / bonusNeuThreshold). Offers without that snapshot keep the
  // old rule (252,10 € netto = 300 € brutto, ab 3.000 €) — see pricing-core.js.
  {
    key: 'NEUKUNDENBONUS_BRUTTO', value: 250,
    label: 'Neukundenbonus (Brutto)', unit: '€', type: 'euro', section: 'zuschuss', order: 3,
    description: 'Bruttowert des Neukundenbonus. Gilt für neue Angebote — gespeicherte Angebote/Entwürfe behalten ihren Wert.',
  },
  {
    key: 'NEUKUNDENBONUS_SCHWELLE', value: 5000,
    label: 'Neukundenbonus ab Auftragswert', unit: '€', type: 'euro', section: 'zuschuss', order: 3.5,
    description: 'Neukundenbonus nur wählbar, wenn der Gesamtwert (brutto, nach Rabatt) diesen Betrag übersteigt. Gilt für neue Angebote.',
  },
  {
    key: 'GRAB_BONUS_MATERIAL_NET', value: 100,
    label: 'Aktion Haltegriff – Material (Netto)', unit: '€', type: 'euro', section: 'zuschuss', order: 4,
    description: 'Materialwert des Gratis-Haltegriffs (30 cm) im Angebot; wird in der Aktionszeile wieder abgezogen',
  },
  {
    key: 'GRAB_BONUS_LABOR_NET', value: 47.06,
    label: 'Aktion Haltegriff – Arbeit (Netto)', unit: '€', type: 'euro', section: 'zuschuss', order: 5,
    description: 'Montagewert des Gratis-Haltegriffs im Angebot (Material + Arbeit = 147,06 € netto = 175 € brutto)',
  },
  {
    key: 'GRAB_BONUS_IDS', value: ['CLPESG30'],
    label: 'Aktion Haltegriff – berechtigte Artikel', type: 'text-list', section: 'zuschuss', order: 6,
    description: 'Artikelnummern (eine pro Zeile), für die "Haltegriff gratis" im Rabatt-Tab angeboten wird. Bei mehreren im Angebot ist der zuerst gelistete gratis. Gilt für neue Angebote — gespeicherte Angebote/Entwürfe behalten ihre Liste.',
  },

  // ── WV EIGENES LAGER ─────────────────────────────────────────────────────
  {
    key: 'WV_OWN_LAGER', value: {},
    label: 'Eigenes WV-Lager', type: 'json', section: 'bu', order: 6,
    description: 'WV-Artikel im eigenen Lager. Format: {"V3WVK09": 5, "V3WV01": 2}',
  },

  {
    key: 'WV_LEFTOVER_USABLE_PERCENT', value: 0.8,
    label: 'WV-Reste: nutzbarer Anteil', unit: '%', type: 'percent', section: 'bu', order: 7,
    description: 'Anteil der Wandverkleidungs-Reste (Verschnitt in m²), der als Fußboden angerechnet wird (0.8 = 80 %). Der Rest ist Schnittverlust und zu kleine Stücke.',
  },
  {
    key: 'WV_LEFTOVER_MIN_M2', value: 0.5,
    label: 'WV-Reste: Mindestmenge', unit: 'm²', type: 'number', section: 'bu', order: 8,
    description: 'Ab dieser nutzbaren Restfläche wird "Reste als Fußboden verwenden" angeboten. Darunter gibt es keine Anrechnung.',
  },

  // ── PRODUKTBILDER-PDF ────────────────────────────────────────────────────
  {
    key: 'PRODUCT_IMAGE_SKIP_IDS',
    value: [],
    label: 'Produktbilder: Ausgeschlossene Artikelnummern',
    type: 'text-list',
    section: 'shared',
    order: 8,
    description: 'Artikelnummern (eine pro Zeile), die nie im Produktbilder-PDF auftauchen',
  },

  // ── ANZEIGE ──────────────────────────────────────────────────────────────
  {
    key: 'BU_SHOW_DA_HASSMANN', value: false,
    label: 'Duschabtrennung (Hassmann, alt) anzeigen', type: 'boolean', section: 'bu', order: 90,
    description: 'Aus: Seite und Menüpunkt „Duschabtrennung“ sind im Badumbau ausgeblendet. Angebote, die diese Seite nutzen, zeigen sie beim Öffnen trotzdem.',
  },
  // ── ARBEITSZEITEN JE TÄTIGKEIT ───────────────────────────────────────────
  // Minutes behind the "Automatischer Arbeitszeit-Vorschlag" (BU). Key suffix =
  // work-task value / suggestion key in script.js. New offers snapshot the
  // whole map (payload.pricingRules.azMinutes); saved offers keep theirs.
  ...[
    ['remove_tub', 'Badewanne entfernen', 45],
    ['install_bathtub', 'Badewanne einbauen', 90],
    ['install_bathtub_screen', 'Wannenaufsatz montieren', 60],
    ['remove_showertub', 'Duschwanne entfernen', 30],
    ['install_tray', 'Duschwanne einbauen', 75],
    ['install_sitzbath', 'Sitzbadewanne einbauen', 120],
    ['remove_shower_curtain', 'Duschvorhang entfernen', 15],
    ['remove_enclosure', 'Duschabtrennung entfernen', 25],
    ['install_shower_curtain', 'Duschvorhang montieren', 15],
    ['install_enclosure', 'Duschabtrennung montieren', 60],
    ['install_distance_profile', 'Abstandsprofil montieren', 20],
    ['trockenbau_duschbereich', 'Trockenbau im Duschbereich', 0],
    ['close_valve', 'Armatur stilllegen', 45],
    ['relocate_faucet', 'Armatur versetzen', 90],
    ['relocate_drain', 'Abfluss verlegen', 30],
    ['install_lifting_unit', 'Hebeanlage einbauen', 0],
    ['convert_faucet', 'Armatur umbauen', 90],
    ['replace_thermostat', 'Thermostat auswechseln', 30],
    ['replace_shower_no_thermo', 'Duschsystem auswechseln', 30],
    ['replace_shower_with_thermo', 'Duschsystem + Thermostat auswechseln', 45],
    ['install_shower_basket', 'Duschkorb montieren', 15],
    ['remove_sink', 'Waschbecken entfernen', 30],
    ['install_sink', 'Waschbecken einbauen', 45],
    ['replace_sink_faucet', 'Waschbecken-Armatur auswechseln', 30],
    ['remove_furniture', 'Bademöbel entfernen', 20],
    ['install_furniture', 'Bademöbel einbauen', 30],
    ['remove_toilet', 'Toilette entfernen', 50],
    ['install_toilet', 'Toilette montieren', 20],
    ['install_shower_wc', 'Dusch-WC einbauen', 60],
    ['trockenbau_wc', 'Trockenbau für das WC', 0],
    ['wv997', 'Wandverkleidung 997×2550 (je Platte)', 30],
    ['wv1497', 'Wandverkleidung 1497×2550 (je Platte)', 40],
    ['silikon', 'Silikon', 10],
    ['flooring_m2', 'Fußboden individuell (je m²)', 8],
    ['flooring_flat', 'Fußboden individuell (ohne Fläche, pauschal)', 25],
    ['grab', 'Haltegriff (je Stück)', 30],
  ].map(([task, label, value], i) => ({
    key: `AZ_MIN_${task}`, value,
    label, unit: 'min', type: 'integer', section: 'arbeitszeiten', order: i + 1,
    description: value === 0
      ? 'Zeit fehlt – mit Handwerk abstimmen. Gilt für neue Angebote.'
      : 'Gilt für neue Angebote — gespeicherte Angebote/Entwürfe behalten ihren Wert.',
  })),

  // ── PREISBERECHNUNG ──────────────────────────────────────────────────────
  {
    key: 'AUTO_RECOMPUTE_PRICING', value: true,
    label: 'Automatische Preisneuberechnung', type: 'boolean', section: 'shared', order: 7,
    description: 'Bei geänderten Angeboten automatisch neu berechnen (inkl. Vigor-Live-Preis). Deaktiviert: der zuletzt gespeicherte Preis bleibt bis zur manuellen Neuberechnung bestehen.',
  },
];

const DEFAULTS_MAP = new Map(CONFIG_SCHEMA.map(d => [d.key, d.value]));

class ConfigService {
  constructor() {
    this._cache = new Map(DEFAULTS_MAP);
  }

  async init() {
    try {
      const docs = await AppConfig.find({}).lean();
      for (const doc of docs) {
        this._cache.set(doc.key, doc.value);
      }
      console.log(`ConfigService: loaded ${docs.length} overrides from DB`);
    } catch (err) {
      console.warn('ConfigService: DB load failed, using defaults:', err.message);
    }
    // Multiple Fly machines: admin edits only hit one machine's cache, so re-sync periodically.
    if (!this._refreshTimer) {
      this._refreshTimer = setInterval(() => this._refresh(), 60_000);
      this._refreshTimer.unref();
    }
  }

  async _refresh() {
    try {
      const docs = await AppConfig.find({}).lean();
      for (const doc of docs) this._cache.set(doc.key, doc.value);
    } catch (err) {
      console.warn('ConfigService: refresh failed, keeping cache:', err.message);
    }
  }

  async seed() {
    for (const item of CONFIG_SCHEMA) {
      await AppConfig.findOneAndUpdate(
        { key: item.key },
        { $setOnInsert: { key: item.key, value: item.value } },
        { upsert: true, new: false },
      );
    }
    console.log('ConfigService: seeded defaults');
  }

  get(key, fallback) {
    if (this._cache.has(key)) return this._cache.get(key);
    return fallback !== undefined ? fallback : DEFAULTS_MAP.get(key);
  }

  async set(key, value) {
    await AppConfig.findOneAndUpdate({ key }, { $set: { value } }, { upsert: true });
    this._cache.set(key, value);
  }

  async setMany(updates) {
    for (const [key, value] of Object.entries(updates)) {
      const def = CONFIG_SCHEMA.find(d => d.key === key);
      const coerced = def?.type === 'boolean' ? Boolean(value)
        : (def?.type === 'json' || def?.type === 'text-list') ? value
        : Number(value);
      await this.set(key, coerced);
    }
  }
}

export default new ConfigService();
