// @ts-nocheck
import PDFDocument from 'pdfkit';
import https from 'https';
import http from 'http';

// ─── DESIGN TOKENS ────────────────────────────────────────────────────────────
const SIDEBAR_BG   = '#1C2D40';   // dark navy
const SIDEBAR_BAR  = '#2D4459';   // progress bar background (lighter than sidebar)
const ACCENT       = '#E8A838';   // golden amber
const SIDEBAR_TEXT = '#FFFFFF';
const SIDEBAR_MUTED = '#9AAFC0';
const MAIN_TEXT    = '#2D2D2D';
const MAIN_MUTED   = '#8A8A8A';
const MAIN_LINE    = '#EBEBEB';

// ─── LAYOUT ──────────────────────────────────────────────────────────────────
const PAGE_W  = 595;
const PAGE_H  = 842;
const SIDE_W  = 196;
const SIDE_P  = 16;              // sidebar horizontal padding
const MAIN_X  = SIDE_W + 18;
const MAIN_W  = PAGE_W - MAIN_X - 20;

// ─── TRANSLATIONS ─────────────────────────────────────────────────────────────
const LABELS = {
  fr: {
    profile:      'PROFIL',
    experience:   'EXPÉRIENCE PROFESSIONNELLE',
    education:    'FORMATION',
    skills:       'COMPÉTENCES',
    certifications: 'CERTIFICATIONS',
    portfolio:    'PORTFOLIO / PROJETS',
    languages:    'LANGUES',
    contact:      'CONTACT',
    present:      'Présent',
    ongoing:      'En cours',
    impact:       'Impact',
  },
  en: {
    profile:      'PROFILE',
    experience:   'WORK EXPERIENCE',
    education:    'EDUCATION',
    skills:       'SKILLS',
    certifications: 'CERTIFICATIONS',
    portfolio:    'PORTFOLIO / PROJECTS',
    languages:    'LANGUAGES',
    contact:      'CONTACT',
    present:      'Present',
    ongoing:      'Ongoing',
    impact:       'Impact',
  },
} as const;

// ─── MONTHS ───────────────────────────────────────────────────────────────────
const MO_FR = ['Jan','Fév','Mar','Avr','Mai','Jun','Jul','Aoû','Sep','Oct','Nov','Déc'];
const MO_EN = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

function fmt(d: any, lang: 'fr' | 'en'): string {
  if (!d) return '';
  const date = new Date(d);
  if (isNaN(date.getTime())) return '';
  const mo = lang === 'fr' ? MO_FR : MO_EN;
  return `${mo[date.getMonth()]} ${date.getFullYear()}`;
}

// ─── IMAGE UTILS ─────────────────────────────────────────────────────────────

/**
 * Force JPEG via la transformation Cloudinary dans l'URL.
 * PDFKit ne supporte que JPEG et PNG — WebP/AVIF/AVIF causent "Unknown image format".
 * Pour les URLs non-Cloudinary, l'URL est retournée inchangée.
 */
function forceCloudinaryJpeg(url: string): string {
  if (!url || !url.includes('cloudinary.com')) return url;
  // Insère les params de transformation juste après /upload/
  // Gère le cas où des transformations existent déjà (ex: /upload/v123/...)
  return url.replace('/upload/', '/upload/f_jpg,w_400,h_400,c_fill,g_face/');
}

/**
 * Télécharge une image pour PDFKit.
 * - Force JPEG si l'URL est Cloudinary
 * - Vérifie le Content-Type (JPEG ou PNG uniquement)
 * - Retourne null silencieusement si le format est incompatible ou en cas d'erreur
 */
async function fetchImageForPdf(url: string): Promise<Buffer | null> {
  const targetUrl = forceCloudinaryJpeg(url);
  try {
    const mod = targetUrl.startsWith('https') ? https : http;
    return await new Promise<Buffer | null>((res, rej) => {
      const req = mod.get(targetUrl, { timeout: 8000 }, (r) => {
        const ct = (r.headers['content-type'] || '').toLowerCase();
        if (!ct.includes('jpeg') && !ct.includes('jpg') && !ct.includes('png')) {
          console.warn(`[CV Generator] Format non supporté par PDFKit: "${ct}" — avatar ignoré (fallback initiale)`);
          r.resume(); // vide le body pour libérer la connexion
          return res(null);
        }
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => {
          const buf = Buffer.concat(chunks);
          if (buf.length < 100) { res(null); return; }
          res(buf);
        });
        r.on('error', rej);
      });
      req.on('error', rej);
      req.on('timeout', () => { req.destroy(); rej(new Error('timeout')); });
    });
  } catch (err) {
    console.warn('[CV Generator] Erreur téléchargement avatar:', err instanceof Error ? err.message : err);
    return null;
  }
}

// ─── MAIN EXPORT ─────────────────────────────────────────────────────────────
export async function generateCvPdfBuffer(profile: any, lang: 'fr' | 'en' = 'fr'): Promise<Buffer> {
  const T = LABELS[lang];

  // Normalise data
  const name        = profile.preferred_name || profile.full_name || '';
  const initial     = (name[0] || '?').toUpperCase();
  const bio         = profile.bio?.trim() || '';
  const dreamCareer = profile.dream_career || '';
  const experiences = (profile.experiences || []).slice().sort((a: any, b: any) =>
    new Date(b.startDate || b.start_date || 0).getTime() -
    new Date(a.startDate || a.start_date || 0).getTime()
  );
  const education  = profile.education    || [];
  const skills     = profile.skills       || [];
  const certs      = profile.certifications || [];
  const portfolio  = profile.portfolio    || [];
  const languages  = profile.languages_spoken || [];
  const social     = profile.social_links || {};

  // Pre-fetch avatar — force JPEG pour compatibilité PDFKit, fallback initiale si échec
  const avatarRawUrl = profile.avatarUrl || profile.avatar_url || null;
  const avatarBuffer = avatarRawUrl ? await fetchImageForPdf(avatarRawUrl) : null;
  if (avatarRawUrl) {
    console.log(`[CV Generator] Avatar ${avatarBuffer ? 'chargé' : 'non chargé (fallback initiale)'} — ${forceCloudinaryJpeg(avatarRawUrl).split('/upload/')[1]?.split('/')[0] ?? 'local'}`);
  }

  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: `CV - ${name}`, Author: name } });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      // ── Draw sidebar background ─────────────────────────────────────────────
      doc.rect(0, 0, SIDE_W, PAGE_H).fill(SIDEBAR_BG);

      // =========================================================================
      // SIDEBAR
      // =========================================================================
      let sy = 28; // sidebar cursor y

      // ── Avatar ───────────────────────────────────────────────────────────────
      const CX = SIDE_W / 2;
      const CY = sy + 46;
      const R  = 42;

      if (avatarBuffer) {
        doc.save();
        doc.circle(CX, CY, R).clip();
        doc.image(avatarBuffer, CX - R, CY - R, { width: R * 2, height: R * 2 });
        doc.restore();
        // thin white ring
        doc.save().circle(CX, CY, R).strokeColor('#FFFFFF').lineWidth(1.5).stroke().restore();
      } else {
        // Initials circle
        doc.circle(CX, CY, R).fill(ACCENT);
        doc.fillColor(SIDEBAR_BG).font('Helvetica-Bold').fontSize(30);
        doc.text(initial, CX - 16, CY - 16, { width: 32, align: 'center' });
      }

      sy = CY + R + 14;

      // ── Name ─────────────────────────────────────────────────────────────────
      if (name) {
        doc.fillColor(SIDEBAR_TEXT).font('Helvetica-Bold').fontSize(13.5);
        const nameH = doc.heightOfString(name, { width: SIDE_W - SIDE_P * 2 });
        doc.text(name, SIDE_P, sy, { width: SIDE_W - SIDE_P * 2, align: 'center' });
        sy += nameH + 6;
      }

      // ── Dream career ──────────────────────────────────────────────────────────
      if (dreamCareer) {
        doc.fillColor(ACCENT).font('Helvetica').fontSize(9);
        const dcH = doc.heightOfString(dreamCareer, { width: SIDE_W - SIDE_P * 2 });
        doc.text(dreamCareer, SIDE_P, sy, { width: SIDE_W - SIDE_P * 2, align: 'center' });
        sy += dcH + 14;
      } else {
        sy += 8;
      }

      // accent separator
      doc.moveTo(SIDE_P, sy).lineTo(SIDE_W - SIDE_P, sy).strokeColor(ACCENT).lineWidth(0.6).stroke();
      sy += 12;

      // ── Sidebar section title helper ─────────────────────────────────────────
      const sideTitle = (label: string) => {
        doc.fillColor(ACCENT).font('Helvetica-Bold').fontSize(7.5);
        doc.text(label, SIDE_P, sy, { width: SIDE_W - SIDE_P * 2, characterSpacing: 1.2 });
        sy += 12;
        doc.moveTo(SIDE_P, sy).lineTo(SIDE_W - SIDE_P, sy).strokeColor(ACCENT).lineWidth(0.3).stroke();
        sy += 8;
      };

      // ── CONTACT ───────────────────────────────────────────────────────────────
      sideTitle(T.contact);
      const contactItems: string[] = [];
      const loc = [profile.city, profile.country].filter(Boolean).join(', ');
      if (loc) contactItems.push(loc);
      if (profile.phone) contactItems.push(profile.phone);
      if (profile.email) contactItems.push(profile.email);
      if (social.linkedin) contactItems.push(social.linkedin.replace(/^https?:\/\/(www\.)?linkedin\.com\/in\//, 'li/'));
      if (social.github)   contactItems.push(social.github.replace(/^https?:\/\/(www\.)?github\.com\//, 'gh/'));
      if (social.website)  contactItems.push(social.website.replace(/^https?:\/\/(?:www\.)?/, ''));
      if (social.behance)  contactItems.push(social.behance.replace(/^https?:\/\/(?:www\.)?/, ''));

      for (const item of contactItems) {
        doc.fillColor(SIDEBAR_TEXT).font('Helvetica').fontSize(8.5);
        const h = doc.heightOfString(item, { width: SIDE_W - SIDE_P * 2 });
        doc.text(item, SIDE_P, sy, { width: SIDE_W - SIDE_P * 2 });
        sy += h + 5;
      }
      sy += 8;

      // ── SKILLS ────────────────────────────────────────────────────────────────
      if (skills.length > 0) {
        sideTitle(T.skills);
        const barW = SIDE_W - SIDE_P * 2;
        const barH = 4;
        const levelMax = 4;

        for (const sk of skills.slice(0, 12)) {
          doc.fillColor(SIDEBAR_TEXT).font('Helvetica').fontSize(8.5);
          doc.text(sk.name || '', SIDE_P, sy, { width: barW });
          sy += 12;

          // background bar
          doc.rect(SIDE_P, sy, barW, barH).fill(SIDEBAR_BAR);
          // filled bar
          const lvl = Math.min(Math.max(Number(sk.level) || 2, 1), levelMax);
          doc.rect(SIDE_P, sy, (lvl / levelMax) * barW, barH).fill(ACCENT);
          sy += barH + 9;
        }
        sy += 6;
      }

      // ── LANGUES ───────────────────────────────────────────────────────────────
      if (languages.length > 0) {
        sideTitle(T.languages);
        for (const lg of languages) {
          doc.fillColor(SIDEBAR_TEXT).font('Helvetica').fontSize(8.5);
          doc.text(`• ${lg}`, SIDE_P, sy, { width: SIDE_W - SIDE_P * 2 });
          sy += 13;
        }
        sy += 6;
      }

      // ── CERTIFICATIONS (sidebar) ───────────────────────────────────────────
      if (certs.length > 0) {
        sideTitle(T.certifications);
        for (const cert of certs.slice(0, 5)) {
          const cname  = cert.name || cert.title || '';
          const issuer = cert.issuer || '';
          const cdate  = fmt(cert.issueDate || cert.issue_date, lang);

          doc.fillColor(SIDEBAR_TEXT).font('Helvetica-Bold').fontSize(8.5);
          const cnH = doc.heightOfString(cname, { width: SIDE_W - SIDE_P * 2 });
          doc.text(cname, SIDE_P, sy, { width: SIDE_W - SIDE_P * 2 });
          sy += cnH + 2;

          if (issuer) {
            const sub = [issuer, cdate].filter(Boolean).join(' · ');
            doc.fillColor(SIDEBAR_MUTED).font('Helvetica').fontSize(7.5);
            const subH = doc.heightOfString(sub, { width: SIDE_W - SIDE_P * 2 });
            doc.text(sub, SIDE_P, sy, { width: SIDE_W - SIDE_P * 2 });
            sy += subH + 4;
          }
          sy += 5;
        }
      }

      // =========================================================================
      // MAIN COLUMN
      // =========================================================================
      let my = 32; // main cursor y

      // ── Main section title helper ────────────────────────────────────────────
      const mainTitle = (label: string) => {
        doc.fillColor(ACCENT).font('Helvetica-Bold').fontSize(8.5);
        doc.text(label, MAIN_X, my, { width: MAIN_W, characterSpacing: 1 });
        my += 12;
        doc.moveTo(MAIN_X, my).lineTo(MAIN_X + MAIN_W, my).strokeColor(MAIN_LINE).lineWidth(0.8).stroke();
        my += 9;
      };

      const checkBreak = (needed: number) => {
        if (my + needed > PAGE_H - 25) {
          doc.addPage();
          doc.rect(0, 0, SIDE_W, PAGE_H).fill(SIDEBAR_BG); // re-draw sidebar bg on page 2+
          my = 30;
        }
      };

      // ── PROFIL ────────────────────────────────────────────────────────────────
      if (bio) {
        mainTitle(T.profile);
        doc.fillColor(MAIN_TEXT).font('Helvetica').fontSize(9.5);
        const bioH = doc.heightOfString(bio, { width: MAIN_W });
        doc.text(bio, MAIN_X, my, { width: MAIN_W, align: 'justify' });
        my += bioH + 18;
      }

      // ── EXPÉRIENCES ───────────────────────────────────────────────────────────
      if (experiences.length > 0) {
        checkBreak(55);
        mainTitle(T.experience);

        for (const exp of experiences) {
          const role  = exp.role || exp.title || '';
          const org   = exp.organization || exp.company || '';
          const isCur = exp.isCurrent || exp.currentlyWorking || exp.is_current;
          const startD = fmt(exp.startDate || exp.start_date, lang);
          const endD   = isCur ? T.present : fmt(exp.endDate || exp.end_date, lang);
          const dates  = [startD, endD].filter(Boolean).join(' – ');
          const header = org ? `${role} — ${org}` : role;

          checkBreak(45);

          // Role line + date (right)
          doc.fillColor(MAIN_TEXT).font('Helvetica-Bold').fontSize(10.5);
          const headerH = doc.heightOfString(header, { width: MAIN_W - 88 });
          doc.text(header, MAIN_X, my, { width: MAIN_W - 88 });

          doc.fillColor(MAIN_MUTED).font('Helvetica').fontSize(8.5);
          doc.text(dates, MAIN_X + MAIN_W - 86, my, { width: 86, align: 'right' });
          my += headerH + 4;

          if (exp.description) {
            doc.fillColor(MAIN_TEXT).font('Helvetica').fontSize(9);
            const dH = doc.heightOfString(exp.description, { width: MAIN_W });
            doc.text(exp.description, MAIN_X, my, { width: MAIN_W });
            my += dH + 3;
          }

          if (exp.impact) {
            doc.fillColor(MAIN_MUTED).font('Helvetica-Oblique').fontSize(8.5);
            const iText = `↗ ${T.impact} : ${exp.impact}`;
            const iH = doc.heightOfString(iText, { width: MAIN_W });
            doc.text(iText, MAIN_X, my, { width: MAIN_W });
            my += iH + 3;
          }

          my += 5;
          doc.moveTo(MAIN_X, my).lineTo(MAIN_X + MAIN_W, my).strokeColor(MAIN_LINE).lineWidth(0.3).stroke();
          my += 9;
        }
        my += 3;
      }

      // ── FORMATION ─────────────────────────────────────────────────────────────
      if (education.length > 0) {
        checkBreak(45);
        mainTitle(T.education);

        for (const edu of education) {
          const degree  = edu.degree || '';
          const field   = edu.field  || '';
          const inst    = edu.institution || edu.school || '';
          const country = edu.country || '';
          const studying = edu.currentlyStudying || edu.currently_studying;
          const startD  = fmt(edu.startDate || edu.start_date, lang);
          const endD    = studying ? T.ongoing : fmt(edu.endDate || edu.end_date, lang);
          const dates   = [startD, endD].filter(Boolean).join(' – ');
          const degree_label = [degree, field].filter(Boolean).join(', ');

          checkBreak(38);

          doc.fillColor(MAIN_TEXT).font('Helvetica-Bold').fontSize(10.5);
          const dlH = doc.heightOfString(degree_label, { width: MAIN_W - 88 });
          doc.text(degree_label, MAIN_X, my, { width: MAIN_W - 88 });

          doc.fillColor(MAIN_MUTED).font('Helvetica').fontSize(8.5);
          doc.text(dates, MAIN_X + MAIN_W - 86, my, { width: 86, align: 'right' });
          my += dlH + 4;

          const subLine = [inst, country].filter(Boolean).join(', ');
          if (subLine) {
            doc.fillColor(MAIN_MUTED).font('Helvetica').fontSize(9);
            const sH = doc.heightOfString(subLine, { width: MAIN_W });
            doc.text(subLine, MAIN_X, my, { width: MAIN_W });
            my += sH + 4;
          }
          my += 8;
        }
        my += 3;
      }

      // ── PORTFOLIO ─────────────────────────────────────────────────────────────
      if (portfolio.length > 0) {
        checkBreak(40);
        mainTitle(T.portfolio);

        for (const item of portfolio) {
          checkBreak(32);
          const title = item.title || '';
          doc.fillColor(MAIN_TEXT).font('Helvetica-Bold').fontSize(10);
          const tH = doc.heightOfString(title, { width: MAIN_W });
          doc.text(title, MAIN_X, my, { width: MAIN_W });
          my += tH + 3;

          if (item.url) {
            doc.fillColor(ACCENT).font('Helvetica').fontSize(8.5);
            doc.text(item.url, MAIN_X, my, { width: MAIN_W });
            my += 12;
          }

          if (item.description) {
            doc.fillColor(MAIN_TEXT).font('Helvetica').fontSize(9);
            const dH = doc.heightOfString(item.description, { width: MAIN_W });
            doc.text(item.description, MAIN_X, my, { width: MAIN_W });
            my += dH + 4;
          }
          my += 7;
        }
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
