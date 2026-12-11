// The countries group of lib/i18n/en.json and el.json (WORDS-GREEK-GAMES,
// Anghelo, 11 December). lib/flags flagName reads the words files first, then
// Intl.DisplayNames; Hermes on Android has no Intl.DisplayNames, so without
// this table a footballer's nationality fell back to the server's English.
//
// The names are generated, never typed: Node's own Intl.DisplayNames (full
// ICU, CLDR data) names every officially assigned ISO 3166-1 alpha-2 code in
// English and Greek, tidied by tidyName (Anghelo, 11 December). OVERRIDES (the
// 40 entries the words files held before, in their order, then Kosovo and the
// two Congos) win over the generated names. After a Node
// upgrade, or to change an override, run:
//
//   node scripts/country-names/generate.cjs
//
// tests/country-names/generated.test.ts fails when the committed table and
// this script disagree.
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const LANGUAGES = ['en', 'el'];

/** Kept as the words files had them (phone field, N4b-1a), and the codes
 *  Intl doesn't name or names as another country: the home nations, the old
 *  countries (lib/flags) and Kosovo (a user-assigned code, not ISO). */
const OVERRIDES = {
  en: {
    'GB-ENG': 'England',
    'GB-SCT': 'Scotland',
    'GB-WLS': 'Wales',
    'GB-NIR': 'Northern Ireland',
    FRG: 'West Germany',
    DD: 'East Germany',
    SU: 'Soviet Union',
    YU: 'Yugoslavia',
    TCH: 'Czechoslovakia',
    CY: 'Cyprus',
    GR: 'Greece',
    GB: 'United Kingdom',
    IE: 'Ireland',
    US: 'United States',
    CA: 'Canada',
    DE: 'Germany',
    FR: 'France',
    IT: 'Italy',
    ES: 'Spain',
    PT: 'Portugal',
    NL: 'Netherlands',
    BE: 'Belgium',
    CH: 'Switzerland',
    AT: 'Austria',
    SE: 'Sweden',
    NO: 'Norway',
    DK: 'Denmark',
    FI: 'Finland',
    PL: 'Poland',
    RO: 'Romania',
    BG: 'Bulgaria',
    TR: 'Turkey',
    IL: 'Israel',
    AE: 'United Arab Emirates',
    EG: 'Egypt',
    IN: 'India',
    AU: 'Australia',
    NZ: 'New Zealand',
    ZA: 'South Africa',
    BR: 'Brazil',
    XK: 'Kosovo',
    CD: 'DR Congo',
    CG: 'Congo',
  },
  el: {
    'GB-ENG': 'Αγγλία',
    'GB-SCT': 'Σκωτία',
    'GB-WLS': 'Ουαλία',
    'GB-NIR': 'Βόρεια Ιρλανδία',
    FRG: 'Δυτική Γερμανία',
    DD: 'Ανατολική Γερμανία',
    SU: 'Σοβιετική Ένωση',
    YU: 'Γιουγκοσλαβία',
    TCH: 'Τσεχοσλοβακία',
    CY: 'Κύπρος',
    GR: 'Ελλάδα',
    GB: 'Ηνωμένο Βασίλειο',
    IE: 'Ιρλανδία',
    US: 'Ηνωμένες Πολιτείες',
    CA: 'Καναδάς',
    DE: 'Γερμανία',
    FR: 'Γαλλία',
    IT: 'Ιταλία',
    ES: 'Ισπανία',
    PT: 'Πορτογαλία',
    NL: 'Ολλανδία',
    BE: 'Βέλγιο',
    CH: 'Ελβετία',
    AT: 'Αυστρία',
    SE: 'Σουηδία',
    NO: 'Νορβηγία',
    DK: 'Δανία',
    FI: 'Φινλανδία',
    PL: 'Πολωνία',
    RO: 'Ρουμανία',
    BG: 'Βουλγαρία',
    TR: 'Τουρκία',
    IL: 'Ισραήλ',
    AE: 'Ηνωμένα Αραβικά Εμιράτα',
    EG: 'Αίγυπτος',
    IN: 'Ινδία',
    AU: 'Αυστραλία',
    NZ: 'Νέα Ζηλανδία',
    ZA: 'Νότια Αφρική',
    BR: 'Βραζιλία',
    XK: 'Κοσσυφοπέδιο',
    CD: 'ΛΔ Κονγκό',
    CG: 'Κονγκό',
  },
};

/** The codes written by hand: not ISO 3166-1 codes in use today. */
const SPECIAL = ['GB-ENG', 'GB-SCT', 'GB-WLS', 'GB-NIR', 'FRG', 'DD', 'SU', 'YU', 'TCH', 'XK'];

/** ISO 3166-1's exceptionally reserved codes: named by ICU, not countries. */
const RESERVED = new Set(['AC', 'CP', 'CQ', 'DG', 'EA', 'EU', 'EZ', 'FX', 'IC', 'SU', 'TA', 'UK', 'UN']);

/** ISO 3166-1's user-assigned codes: AA, QM–QZ, XA–XZ, ZZ. */
function userAssigned(code) {
  return code === 'AA' || code === 'ZZ' || code[0] === 'X' || (code[0] === 'Q' && code[1] >= 'M');
}

/** Every officially assigned ISO 3166-1 alpha-2 code (249), A→Z: the
 *  two-letter codes ICU names, less the user-assigned, the exceptionally
 *  reserved, and the deprecated ones ICU maps to another code (BU → MM). */
function isoCodes() {
  const names = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const codes = [];
  for (const a of letters) {
    for (const b of letters) {
      const code = a + b;
      if (!names.of(code) || userAssigned(code) || RESERVED.has(code)) continue;
      if (Intl.getCanonicalLocales(`und-${code}`)[0] !== `und-${code}`) continue;
      codes.push(code);
    }
  }
  return codes;
}

/** CLDR's short forms, written out (Anghelo, 11 December): in English "&"
 *  is "and" and "St." is "Saint"; in Greek " - " is "-". Only for the
 *  generated names, never the overrides. */
function tidyName(language, name) {
  if (language === 'en') return name.replace(/ & /g, ' and ').replace(/\bSt\. /g, 'Saint ');
  return name.replace(/ - /g, '-');
}

/** { en: { code: name }, el: { code: name } }: the overrides in their
 *  order, then every other ISO code A→Z with Intl's name. */
function render() {
  const codes = isoCodes();
  return Object.fromEntries(
    LANGUAGES.map((language) => {
      const names = new Intl.DisplayNames([language], { type: 'region', fallback: 'none' });
      const table = { ...OVERRIDES[language] };
      for (const code of codes) {
        if (code in table) continue;
        const name = names.of(code);
        if (!name || name === code) throw new Error(`Intl has no ${language} name for ${code}: is Node built with full ICU?`);
        table[code] = tidyName(language, name);
      }
      return [language, table];
    }),
  );
}

function wordsFile(language) {
  return path.join(ROOT, 'lib', 'i18n', `${language}.json`);
}

/** The words file with its countries group replaced; every other key, and
 *  the file's order, stays as it was. */
function withCountries(text, countries) {
  const words = JSON.parse(text.replace(/\r\n/g, '\n'));
  if (!words.countries) throw new Error('The words file has no countries group');
  words.countries = countries;
  return `${JSON.stringify(words, null, 2)}\n`;
}

if (require.main === module) {
  const tables = render();
  for (const language of LANGUAGES) {
    const file = wordsFile(language);
    fs.writeFileSync(file, withCountries(fs.readFileSync(file, 'utf8'), tables[language]));
  }
  console.log(`Wrote ${Object.keys(tables.en).length} countries to en.json and el.json (CLDR ${process.versions.cldr})`);
}

module.exports = { render, isoCodes, tidyName, withCountries, wordsFile, OVERRIDES, SPECIAL };
