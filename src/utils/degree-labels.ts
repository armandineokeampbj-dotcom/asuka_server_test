const DEGREE_LABELS: Record<string, { en: string; fr: string }> = {
  bachelor:     { en: "Bachelor's Degree",              fr: "Licence" },
  licence:      { en: "Licence (French)",               fr: "Licence" },
  master:       { en: "Master's Degree",                fr: "Master" },
  mba:          { en: "MBA",                            fr: "MBA" },
  phd:          { en: "PhD / Doctorate",                fr: "Doctorat (PhD)" },
  doctorate:    { en: "Doctorate",                      fr: "Doctorat" },
  bts:          { en: "BTS (French Technical Diploma)", fr: "BTS" },
  dut:          { en: "DUT (French Technical Diploma)", fr: "DUT" },
  dea:          { en: "DEA (Advanced Studies Diploma)", fr: "DEA" },
  engineer:     { en: "Engineering Degree",             fr: "Diplôme d'Ingénieur" },
  vocational:   { en: "Vocational Training",            fr: "Formation Professionnelle" },
  professional: { en: "Professional Certificate",       fr: "Certificat Professionnel" },
  certificate:  { en: "Certificate",                    fr: "Certificat" },
  highschool:   { en: "High School Diploma",            fr: "Baccalauréat / BAC" },
  bac:          { en: "Baccalauréat (French)",          fr: "Baccalauréat" },
  associate:    { en: "Associate Degree",               fr: "Diplôme d'études supérieures courtes" },
  diploma:      { en: "Diploma",                        fr: "Diplôme" },
  postdoctoral: { en: "Postdoctoral Fellowship",        fr: "Bourse Postdoctorale" },
  other:        { en: "Other",                          fr: "Autre" },
};

export function getDegreeLabelByLang(value: string, lang: 'en' | 'fr' = 'en'): string {
  return DEGREE_LABELS[value]?.[lang] ?? value;
}
