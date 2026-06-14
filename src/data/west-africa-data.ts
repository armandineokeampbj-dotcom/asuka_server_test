/**
 * West Africa Countries and Cities Data
 * Used for profile country and city selection
 */

export const WEST_AFRICA_COUNTRIES = [
  { code: "BJ", name: "Benin", name_fr: "Bénin" },
  { code: "BF", name: "Burkina Faso", name_fr: "Burkina Faso" },
  { code: "CV", name: "Cabo Verde", name_fr: "Cap-Vert" },
  { code: "CI", name: "Côte d'Ivoire", name_fr: "Côte d'Ivoire" },
  { code: "GM", name: "Gambia", name_fr: "Gambie" },
  { code: "GH", name: "Ghana", name_fr: "Ghana" },
  { code: "GN", name: "Guinea", name_fr: "Guinée" },
  { code: "GW", name: "Guinea-Bissau", name_fr: "Guinée-Bissau" },
  { code: "LR", name: "Liberia", name_fr: "Liberia" },
  { code: "ML", name: "Mali", name_fr: "Mali" },
  { code: "MR", name: "Mauritania", name_fr: "Mauritanie" },
  { code: "NE", name: "Niger", name_fr: "Niger" },
  { code: "SN", name: "Senegal", name_fr: "Sénégal" },
  { code: "SL", name: "Sierra Leone", name_fr: "Sierra Leone" },
  { code: "TG", name: "Togo", name_fr: "Togo" },
];

export const WEST_AFRICA_CITIES: Record<string, Array<{ name: string; name_fr: string }>> = {
  BJ: [
    { name: "Cotonou", name_fr: "Cotonou" },
    { name: "Porto-Novo", name_fr: "Porto-Novo" },
    { name: "Parakou", name_fr: "Parakou" },
    { name: "Abomey", name_fr: "Abomey" },
    { name: "Ouidah", name_fr: "Ouidah" },
  ],
  BF: [
    { name: "Ouagadougou", name_fr: "Ouagadougou" },
    { name: "Bobo-Dioulasso", name_fr: "Bobo-Dioulasso" },
    { name: "Koudougou", name_fr: "Koudougou" },
    { name: "Ouahigouya", name_fr: "Ouahigouya" },
    { name: "Tenkodogo", name_fr: "Tenkodogo" },
  ],
  CV: [
    { name: "Praia", name_fr: "Praia" },
    { name: "Mindelo", name_fr: "Mindelo" },
    { name: "Santa Maria", name_fr: "Santa Maria" },
    { name: "Tarrafal", name_fr: "Tarrafal" },
  ],
  CI: [
    { name: "Abidjan", name_fr: "Abidjan" },
    { name: "Yamoussoukro", name_fr: "Yamoussoukro" },
    { name: "Bouaké", name_fr: "Bouaké" },
    { name: "Daloa", name_fr: "Daloa" },
    { name: "San-Pédro", name_fr: "San-Pédro" },
    { name: "Gagnoa", name_fr: "Gagnoa" },
  ],
  GM: [
    { name: "Banjul", name_fr: "Banjul" },
    { name: "Serekunda", name_fr: "Serekunda" },
    { name: "Bakau", name_fr: "Bakau" },
    { name: "Lamin", name_fr: "Lamin" },
  ],
  GH: [
    { name: "Accra", name_fr: "Accra" },
    { name: "Kumasi", name_fr: "Kumasi" },
    { name: "Takoradi", name_fr: "Takoradi" },
    { name: "Tema", name_fr: "Tema" },
    { name: "Cape Coast", name_fr: "Cape Coast" },
    { name: "Sekondi", name_fr: "Sekondi" },
  ],
  GN: [
    { name: "Conakry", name_fr: "Conakry" },
    { name: "Kindia", name_fr: "Kindia" },
    { name: "Mamou", name_fr: "Mamou" },
    { name: "Quanah", name_fr: "Quanah" },
    { name: "Laboraté", name_fr: "Laboraté" },
  ],
  GW: [
    { name: "Bissau", name_fr: "Bissau" },
    { name: "Bafatá", name_fr: "Bafatá" },
    { name: "Gabu", name_fr: "Gabu" },
    { name: "Cacheu", name_fr: "Cacheu" },
  ],
  LR: [
    { name: "Monrovia", name_fr: "Monrovia" },
    { name: "Gbarnga", name_fr: "Gbarnga" },
    { name: "Buchanan", name_fr: "Buchanan" },
    { name: "Kakata", name_fr: "Kakata" },
  ],
  ML: [
    { name: "Bamako", name_fr: "Bamako" },
    { name: "Ségou", name_fr: "Ségou" },
    { name: "Mopti", name_fr: "Mopti" },
    { name: "Timbuktu", name_fr: "Tombouctou" },
    { name: "Gao", name_fr: "Gao" },
    { name: "Kayes", name_fr: "Kayes" },
  ],
  MR: [
    { name: "Nouakchott", name_fr: "Nouakchott" },
    { name: "Nouadhibou", name_fr: "Nouadhibou" },
    { name: "Rosso", name_fr: "Rosso" },
    { name: "Atar", name_fr: "Atar" },
  ],
  NE: [
    { name: "Niamey", name_fr: "Niamey" },
    { name: "Maradi", name_fr: "Maradi" },
    { name: "Zinder", name_fr: "Zinder" },
    { name: "Agadez", name_fr: "Agadez" },
    { name: "Tahoua", name_fr: "Tahoua" },
  ],
  SN: [
    { name: "Dakar", name_fr: "Dakar" },
    { name: "Thiès", name_fr: "Thiès" },
    { name: "Kaolack", name_fr: "Kaolack" },
    { name: "Saint-Louis", name_fr: "Saint-Louis" },
    { name: "Tambacounda", name_fr: "Tambacounda" },
    { name: "Kolda", name_fr: "Kolda" },
    { name: "Louga", name_fr: "Louga" },
  ],
  SL: [
    { name: "Freetown", name_fr: "Freetown" },
    { name: "Bo", name_fr: "Bo" },
    { name: "Kenema", name_fr: "Kenema" },
    { name: "Makeni", name_fr: "Makeni" },
  ],
  TG: [
    { name: "Lomé", name_fr: "Lomé" },
    { name: "Sokodé", name_fr: "Sokodé" },
    { name: "Kpalimé", name_fr: "Kpalimé" },
    { name: "Atakpamé", name_fr: "Atakpamé" },
    { name: "Dapaong", name_fr: "Dapaong" },
  ],
};

/**
 * African Union Official Languages
 * https://au.int/en/documents
 */
export const AFRICAN_LANGUAGES = [
  { code: "ar", name: "Arabic", name_fr: "Arabe" },
  { code: "en", name: "English", name_fr: "Anglais" },
  { code: "fr", name: "French", name_fr: "Français" },
  { code: "pt", name: "Portuguese", name_fr: "Portugais" },
  { code: "sw", name: "Swahili", name_fr: "Swahili" },
];

/**
 * Gender Options
 */
export const GENDER_OPTIONS = [
  { code: "male", name: "Male", name_fr: "Homme" },
  { code: "female", name: "Female", name_fr: "Femme" },
];

/**
 * Utility function to get cities for a country
 */
export function getCitiesByCountry(countryCode: string): Array<{ name: string; name_fr: string }> {
  return WEST_AFRICA_CITIES[countryCode] || [];
}

/**
 * Utility function to find country by code
 */
export function getCountryByCode(code: string) {
  return WEST_AFRICA_COUNTRIES.find(c => c.code === code);
}

/**
 * Utility function to find country by name
 */
export function getCountryByName(name: string) {
  return WEST_AFRICA_COUNTRIES.find(c => c.name.toLowerCase() === name.toLowerCase() || c.name_fr.toLowerCase() === name.toLowerCase());
}
