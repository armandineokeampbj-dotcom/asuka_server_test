/**
 * West Africa Countries and Cities Data
 * Used for profile country and city selection
 */

export const WEST_AFRICA_COUNTRIES = [
  { code: "BJ", name: "Benin",         name_fr: "Bénin",           name_pt: "Benim",           name_ar: "بنين",           name_es: "Benín",          name_sw: "Benin" },
  { code: "BF", name: "Burkina Faso",  name_fr: "Burkina Faso",    name_pt: "Burquina Fasso",  name_ar: "بوركينا فاسو",   name_es: "Burkina Faso",   name_sw: "Burkina Faso" },
  { code: "CV", name: "Cabo Verde",    name_fr: "Cap-Vert",        name_pt: "Cabo Verde",      name_ar: "الرأس الأخضر",   name_es: "Cabo Verde",     name_sw: "Cabo Verde" },
  { code: "CI", name: "Côte d'Ivoire", name_fr: "Côte d'Ivoire",   name_pt: "Costa do Marfim", name_ar: "ساحل العاج",     name_es: "Costa de Marfil",name_sw: "Pwani ya Pembe ya Ndovu" },
  { code: "GM", name: "Gambia",        name_fr: "Gambie",          name_pt: "Gâmbia",          name_ar: "غامبيا",         name_es: "Gambia",         name_sw: "Gambia" },
  { code: "GH", name: "Ghana",         name_fr: "Ghana",           name_pt: "Gana",            name_ar: "غانا",           name_es: "Ghana",          name_sw: "Ghana" },
  { code: "GN", name: "Guinea",        name_fr: "Guinée",          name_pt: "Guiné",           name_ar: "غينيا",          name_es: "Guinea",         name_sw: "Guinea" },
  { code: "GW", name: "Guinea-Bissau", name_fr: "Guinée-Bissau",   name_pt: "Guiné-Bissau",    name_ar: "غينيا بيساو",    name_es: "Guinea-Bisáu",   name_sw: "Guinea-Bissau" },
  { code: "LR", name: "Liberia",       name_fr: "Liberia",         name_pt: "Libéria",         name_ar: "ليبيريا",        name_es: "Liberia",        name_sw: "Liberia" },
  { code: "ML", name: "Mali",          name_fr: "Mali",            name_pt: "Mali",            name_ar: "مالي",           name_es: "Malí",           name_sw: "Mali" },
  { code: "MR", name: "Mauritania",    name_fr: "Mauritanie",      name_pt: "Mauritânia",      name_ar: "موريتانيا",      name_es: "Mauritania",     name_sw: "Mauritania" },
  { code: "NE", name: "Niger",         name_fr: "Niger",           name_pt: "Níger",           name_ar: "النيجر",         name_es: "Níger",          name_sw: "Niger" },
  { code: "SN", name: "Senegal",       name_fr: "Sénégal",         name_pt: "Senegal",         name_ar: "السنغال",        name_es: "Senegal",        name_sw: "Senegal" },
  { code: "SL", name: "Sierra Leone",  name_fr: "Sierra Leone",    name_pt: "Serra Leoa",      name_ar: "سيراليون",       name_es: "Sierra Leona",   name_sw: "Sierra Leone" },
  { code: "TG", name: "Togo",          name_fr: "Togo",            name_pt: "Togo",            name_ar: "توغو",           name_es: "Togo",           name_sw: "Togo" },
];

export const WEST_AFRICA_CITIES: Record<string, Array<{ name: string }>> = {
  BJ: [
    { name: "Cotonou" },
    { name: "Porto-Novo" },
    { name: "Parakou" },
    { name: "Abomey" },
    { name: "Ouidah" },
  ],
  BF: [
    { name: "Ouagadougou" },
    { name: "Bobo-Dioulasso" },
    { name: "Koudougou" },
    { name: "Ouahigouya" },
    { name: "Tenkodogo" },
  ],
  CV: [
    { name: "Praia" },
    { name: "Mindelo" },
    { name: "Santa Maria" },
    { name: "Tarrafal" },
  ],
  CI: [
    { name: "Abidjan" },
    { name: "Yamoussoukro" },
    { name: "Bouaké" },
    { name: "Daloa" },
    { name: "San-Pédro" },
    { name: "Gagnoa" },
  ],
  GM: [
    { name: "Banjul" },
    { name: "Serekunda" },
    { name: "Bakau" },
    { name: "Lamin" },
  ],
  GH: [
    { name: "Accra" },
    { name: "Kumasi" },
    { name: "Takoradi" },
    { name: "Tema" },
    { name: "Cape Coast" },
    { name: "Sekondi" },
  ],
  GN: [
    { name: "Conakry" },
    { name: "Kindia" },
    { name: "Mamou" },
    { name: "Quanah" },
    { name: "Laboraté" },
  ],
  GW: [
    { name: "Bissau" },
    { name: "Bafatá" },
    { name: "Gabu" },
    { name: "Cacheu" },
  ],
  LR: [
    { name: "Monrovia" },
    { name: "Gbarnga" },
    { name: "Buchanan" },
    { name: "Kakata" },
  ],
  ML: [
    { name: "Bamako" },
    { name: "Ségou" },
    { name: "Mopti" },
    { name: "Tombouctou" },
    { name: "Gao" },
    { name: "Kayes" },
  ],
  MR: [
    { name: "Nouakchott" },
    { name: "Nouadhibou" },
    { name: "Rosso" },
    { name: "Atar" },
  ],
  NE: [
    { name: "Niamey" },
    { name: "Maradi" },
    { name: "Zinder" },
    { name: "Agadez" },
    { name: "Tahoua" },
  ],
  SN: [
    { name: "Dakar" },
    { name: "Thiès" },
    { name: "Kaolack" },
    { name: "Saint-Louis" },
    { name: "Tambacounda" },
    { name: "Kolda" },
    { name: "Louga" },
  ],
  SL: [
    { name: "Freetown" },
    { name: "Bo" },
    { name: "Kenema" },
    { name: "Makeni" },
  ],
  TG: [
    { name: "Lomé" },
    { name: "Sokodé" },
    { name: "Kpalimé" },
    { name: "Atakpamé" },
    { name: "Dapaong" },
  ],
};

/**
 * African Union Official Languages
 */
export const AFRICAN_LANGUAGES = [
  { code: "ar", name: "Arabic",     name_fr: "Arabe",     name_pt: "Árabe",    name_ar: "العربية",      name_es: "Árabe",    name_sw: "Kiarabu" },
  { code: "en", name: "English",    name_fr: "Anglais",   name_pt: "Inglês",   name_ar: "الإنجليزية",   name_es: "Inglés",   name_sw: "Kiingereza" },
  { code: "fr", name: "French",     name_fr: "Français",  name_pt: "Francês",  name_ar: "الفرنسية",     name_es: "Francés",  name_sw: "Kifaransa" },
  { code: "pt", name: "Portuguese", name_fr: "Portugais", name_pt: "Português",name_ar: "البرتغالية",   name_es: "Portugués",name_sw: "Kireno" },
  { code: "sw", name: "Swahili",    name_fr: "Swahili",   name_pt: "Suaíli",   name_ar: "السواحيلية",   name_es: "Suajili",  name_sw: "Kiswahili" },
];

/**
 * Gender Options
 */
export const GENDER_OPTIONS = [
  { code: "male",   name: "Male",   name_fr: "Homme",  name_pt: "Masculino", name_ar: "ذكر",   name_es: "Masculino", name_sw: "Mwanaume" },
  { code: "female", name: "Female", name_fr: "Femme",  name_pt: "Feminino",  name_ar: "أنثى",  name_es: "Femenino",  name_sw: "Mwanamke" },
];

/**
 * Get localized name from a data item.
 * Falls back: requested lang → fr → en.
 */
export function getLocalizedName(item: Record<string, any>, lang: string): string {
  if (lang === 'en') return item.name ?? '';
  const field = `name_${lang}`;
  return item[field] || item.name_fr || item.name || '';
}

/**
 * Utility function to get cities for a country
 */
export function getCitiesByCountry(countryCode: string): Array<{ name: string }> {
  return WEST_AFRICA_CITIES[countryCode] || [];
}

/**
 * Utility function to find country by code
 */
export function getCountryByCode(code: string) {
  return WEST_AFRICA_COUNTRIES.find(c => c.code === code);
}

/**
 * Resolves a stored value (code "BJ" or any language name "Bénin") to the
 * French display name. Returns null if val is empty.
 */
export function resolveCountryDisplay(val: string | null | undefined): string | null {
  if (!val) return null;
  if (val.length === 2) {
    const c = WEST_AFRICA_COUNTRIES.find(c => c.code === val.toUpperCase());
    if (c) return c.name_fr || c.name;
  }
  return val;
}

/**
 * Utility function to find country by name (any language)
 */
export function getCountryByName(name: string) {
  const lower = name.toLowerCase();
  return WEST_AFRICA_COUNTRIES.find(c =>
    c.name.toLowerCase() === lower ||
    c.name_fr.toLowerCase() === lower ||
    c.name_pt?.toLowerCase() === lower ||
    c.name_ar === name ||
    c.name_es?.toLowerCase() === lower ||
    c.name_sw?.toLowerCase() === lower
  );
}
