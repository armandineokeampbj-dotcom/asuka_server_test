// @ts-nocheck
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import https from 'https';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { getDegreeLabelByLang } from '../utils/degree-labels';
import { resolveCountryDisplay } from '../data/west-africa-data';

// Résolution robuste : fonctionne depuis dist/services/ (prod) ET src/services/ (dev tsx)
const _logoCandidates = [
  path.join(__dirname, '../assets/asuka-icon.png'),          // dist/assets/ ou src/assets/
  path.join(__dirname, '../../src/assets/asuka-icon.png'),   // fallback dev si __dirname = dist/services
];
const ASUKA_LOGO_PATH = _logoCandidates.find(fs.existsSync) ?? '';
const ASUKA_LOGO_BUFFER: Buffer | null = ASUKA_LOGO_PATH ? fs.readFileSync(ASUKA_LOGO_PATH) : null;
if (!ASUKA_LOGO_BUFFER) console.warn('[CV Generator] asuka-icon.png introuvable — logo QR désactivé');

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
    portfolio:    'PROJETS',
    languages:    'LANGUES',
    contact:      'CONTACT',
    present:      'Présent',
    ongoing:      'En cours',
    impact:       'Impact',
    public_profile: 'PROFIL EN LIGNE',
    qr_label:     'Scannez pour accéder au profil complet',
  },
  en: {
    profile:      'PROFILE',
    experience:   'WORK EXPERIENCE',
    education:    'EDUCATION',
    skills:       'SKILLS',
    certifications: 'CERTIFICATIONS',
    portfolio:    'PROJECTS',
    languages:    'LANGUAGES',
    contact:      'CONTACT',
    present:      'Present',
    ongoing:      'Ongoing',
    impact:       'Impact',
    public_profile: 'ONLINE PROFILE',
    qr_label:     'Scan to access the full profile',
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

  // Pre-generate QR buffer (async, avant la Promise PDFKit)
  const profileSlug = profile.profileSlug || null;
  const frontendUrl = process.env.FRONTEND_URL || 'https://asukaone.netlify.app';
  let qrBuffer: Buffer | null = null;
  if (profileSlug) {
    try {
      qrBuffer = await QRCode.toBuffer(`${frontendUrl}/p/${profileSlug}`, {
        type: 'png',
        errorCorrectionLevel: 'H', // haute redondance — permet de couvrir 30% avec le logo
        width: 480,
        margin: 1,
        color: { dark: '#1C2D40', light: '#FFFFFF' },
      });
    } catch (_) {}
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

      // ── Fond dégradé colonne principale (blanc → bleu-gris très clair) ────────
      const mainGrad = doc.linearGradient(SIDE_W, 0, PAGE_W, PAGE_H);
      mainGrad.stop(0, '#FFFFFF');
      mainGrad.stop(1, '#EBF0F7');
      doc.rect(SIDE_W, 0, PAGE_W - SIDE_W, PAGE_H).fill(mainGrad);

      // =========================================================================
      // SIDEBAR
      // =========================================================================
      let sy = 28; // sidebar cursor y

      // ── Avatar ───────────────────────────────────────────────────────────────
      const CX = SIDE_W / 2;
      const CY = sy + 46;
      const R  = 42;

      // Arc décoratif derrière l'avatar — cercles concentriques dorés semi-transparents
      doc.save();
      doc.opacity(0.08);
      doc.circle(CX, CY, R + 22).fill(ACCENT);
      doc.restore();
      doc.save();
      doc.opacity(0.18);
      doc.circle(CX, CY, R + 12).fill(ACCENT);
      doc.restore();
      doc.save();
      doc.opacity(0.5);
      doc.circle(CX, CY, R + 5).strokeColor(ACCENT).lineWidth(0.6).stroke();
      doc.restore();

      if (avatarBuffer) {
        doc.save();
        doc.circle(CX, CY, R).clip();
        doc.image(avatarBuffer, CX - R, CY - R, { width: R * 2, height: R * 2 });
        doc.restore();
        // Anneau blanc intérieur + anneau doré extérieur
        doc.save().circle(CX, CY, R).strokeColor('#FFFFFF').lineWidth(2).stroke().restore();
        doc.save().circle(CX, CY, R + 2.5).strokeColor(ACCENT).lineWidth(1).stroke().restore();
      } else {
        // Initials circle
        doc.circle(CX, CY, R).fill(ACCENT);
        doc.fillColor(SIDEBAR_BG).font('Helvetica-Bold').fontSize(30);
        doc.text(initial, CX - 16, CY - 16, { width: 32, align: 'center' });
        doc.save().circle(CX, CY, R + 2.5).strokeColor('#FFFFFF').lineWidth(0.8).stroke().restore();
      }

      sy = CY + R + 24;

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

      // ── Icônes de section ────────────────────────────────────────────────────
      type SectionIcon = 'contact' | 'skills' | 'languages' | 'certs' | 'profile' | 'experience' | 'education' | 'portfolio';

      const drawIcon = (type: SectionIcon, ix: number, iy: number) => {
        doc.save();
        switch (type) {

          case 'contact':
            // Enveloppe : rectangle + pli en V
            doc.rect(ix, iy + 1, 9, 6).strokeColor(ACCENT).lineWidth(0.8).stroke();
            doc.moveTo(ix, iy + 1).lineTo(ix + 4.5, iy + 4.5).lineTo(ix + 9, iy + 1)
               .strokeColor(ACCENT).lineWidth(0.8).stroke();
            break;

          case 'skills':
            // Histogramme : 3 barres croissantes
            doc.rect(ix, iy + 5, 2.5, 3).fill(ACCENT);
            doc.rect(ix + 3, iy + 3, 2.5, 5).fill(ACCENT);
            doc.rect(ix + 6, iy + 1, 2.5, 7).fill(ACCENT);
            break;

          case 'languages':
            // Globe : cercle + méridien + équateur
            doc.circle(ix + 4, iy + 4, 3.8).strokeColor(ACCENT).lineWidth(0.7).stroke();
            doc.moveTo(ix + 0.2, iy + 4).lineTo(ix + 7.8, iy + 4).strokeColor(ACCENT).lineWidth(0.5).stroke();
            doc.moveTo(ix + 4, iy + 0.2).lineTo(ix + 4, iy + 7.8).strokeColor(ACCENT).lineWidth(0.5).stroke();
            break;

          case 'certs': {
            // Étoile 5 branches
            const starPts: [number, number][] = [];
            for (let i = 0; i < 10; i++) {
              const r = i % 2 === 0 ? 4 : 1.8;
              const angle = (Math.PI * i / 5) - Math.PI / 2;
              starPts.push([ix + 4.5 + r * Math.cos(angle), iy + 4 + r * Math.sin(angle)]);
            }
            const starPath = `M ${starPts[0][0]} ${starPts[0][1]} ` +
              starPts.slice(1).map(p => `L ${p[0]} ${p[1]}`).join(' ') + ' Z';
            doc.path(starPath).fill(ACCENT);
            break;
          }

          case 'profile':
            // Silhouette : tête + épaules
            doc.circle(ix + 4.5, iy + 2.5, 2.2).strokeColor(ACCENT).lineWidth(0.8).stroke();
            doc.moveTo(ix, iy + 9)
               .bezierCurveTo(ix, iy + 5.5, ix + 4.5, iy + 5.5, ix + 4.5, iy + 5.5)
               .bezierCurveTo(ix + 4.5, iy + 5.5, ix + 9, iy + 5.5, ix + 9, iy + 9)
               .strokeColor(ACCENT).lineWidth(0.8).stroke();
            break;

          case 'experience':
            // Mallette : corps + poignée + séparation horizontale
            doc.rect(ix, iy + 3, 9, 6).strokeColor(ACCENT).lineWidth(0.8).stroke();
            doc.moveTo(ix + 3, iy + 3).lineTo(ix + 3, iy + 1).lineTo(ix + 6, iy + 1).lineTo(ix + 6, iy + 3)
               .strokeColor(ACCENT).lineWidth(0.8).stroke();
            doc.moveTo(ix, iy + 6).lineTo(ix + 9, iy + 6).strokeColor(ACCENT).lineWidth(0.5).stroke();
            break;

          case 'education':
            // Toque de diplôme : losange + corps
            doc.moveTo(ix + 4.5, iy).lineTo(ix + 9, iy + 3).lineTo(ix + 4.5, iy + 6).lineTo(ix, iy + 3)
               .closePath().fill(ACCENT);
            doc.rect(ix + 2, iy + 6, 5, 3).fill(ACCENT);
            break;

          case 'portfolio':
            // Calques : rectangle + 2 lignes internes
            doc.rect(ix, iy + 1, 9, 7).strokeColor(ACCENT).lineWidth(0.7).stroke();
            doc.moveTo(ix, iy + 3.5).lineTo(ix + 9, iy + 3.5).strokeColor(ACCENT).lineWidth(0.4).stroke();
            doc.moveTo(ix, iy + 6).lineTo(ix + 9, iy + 6).strokeColor(ACCENT).lineWidth(0.4).stroke();
            break;
        }
        doc.restore();
      };

      // ── Sidebar section title helper ─────────────────────────────────────────
      const sideTitle = (label: string, icon?: SectionIcon) => {
        const iconW = 9;
        const gap   = 5;
        if (icon) drawIcon(icon, SIDE_P, sy);
        const textX = icon ? SIDE_P + iconW + gap : SIDE_P;
        const textW = SIDE_W - textX - SIDE_P;
        doc.fillColor(ACCENT).font('Helvetica-Bold').fontSize(7.5);
        doc.text(label, textX, sy + 1, { width: textW, characterSpacing: 1.2 });
        sy += 13;
        doc.moveTo(SIDE_P, sy).lineTo(SIDE_W - SIDE_P, sy).strokeColor(ACCENT).lineWidth(0.3).stroke();
        sy += 8;
      };

      // ── CONTACT ───────────────────────────────────────────────────────────────
      sideTitle(T.contact, 'contact');
      const contactItems: string[] = [];
      const loc = [profile.city, resolveCountryDisplay(profile.residence_country || profile.country)].filter(Boolean).join(', ');
      if (loc) contactItems.push(loc);
      if (profile.phone) contactItems.push(profile.phone);
      if (profile.email) contactItems.push(profile.email);

      const ICON_R    = 2.5;
      const ICON_OX   = SIDE_P + ICON_R;
      const ITEM_INDENT = SIDE_P + ICON_R * 2 + 5;
      const ITEM_W    = SIDE_W - ITEM_INDENT - SIDE_P;

      for (const item of contactItems) {
        doc.fillColor(SIDEBAR_TEXT).font('Helvetica').fontSize(8.5);
        const h = doc.heightOfString(item, { width: ITEM_W });
        const dotY = sy + Math.min(h, 11) / 2;
        doc.circle(ICON_OX, dotY, ICON_R).fill(ACCENT);
        doc.fillColor(SIDEBAR_TEXT).text(item, ITEM_INDENT, sy, { width: ITEM_W });
        sy += h + 5;
      }
      sy += 8;

      // ── SKILLS ────────────────────────────────────────────────────────────────
      if (skills.length > 0) {
        sideTitle(T.skills, 'skills');
        const barW = SIDE_W - SIDE_P * 2;
        const barH = 4;
        const levelMax = 4;

        const SKILL_GREEN = '#2ECC71'; // vert premium pour les barres de compétence

        for (const sk of skills.slice(0, 6)) {
          doc.fillColor(SIDEBAR_TEXT).font('Helvetica').fontSize(8.5);
          const skillName = sk.name || '';
          const skillH = doc.heightOfString(skillName, { width: barW });
          doc.text(skillName, SIDE_P, sy, { width: barW });
          sy += skillH + 3;

          // Fond de barre (gris navy)
          doc.rect(SIDE_P, sy, barW, barH).fill(SIDEBAR_BAR);
          // Barre de progression verte
          const lvl = Math.min(Math.max(Number(sk.level) || 2, 1), levelMax);
          doc.rect(SIDE_P, sy, (lvl / levelMax) * barW, barH).fill(SKILL_GREEN);
          sy += barH + 9;
        }
        sy += 6;
      }

      // ── LANGUES ───────────────────────────────────────────────────────────────
      if (languages.length > 0) {
        sideTitle(T.languages, 'languages');
        for (const lg of languages) {
          doc.fillColor(SIDEBAR_TEXT).font('Helvetica').fontSize(8.5);
          doc.text(`• ${lg}`, SIDE_P, sy, { width: SIDE_W - SIDE_P * 2 });
          sy += 13;
        }
        sy += 6;
      }

      // ── CERTIFICATIONS (sidebar) ───────────────────────────────────────────
      if (certs.length > 0) {
        sideTitle(T.certifications, 'certs');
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

      // ── QR CODE PROFIL PUBLIC — ancré en bas de la sidebar ───────────────────
      if (profileSlug && qrBuffer) {
        const fullW   = SIDE_W - SIDE_P * 2;              // 164px
        const qrSize  = Math.round(fullW / 2);             // 82px
        const qrX     = SIDE_P + Math.round((fullW - qrSize) / 2);

        // Mesure la hauteur totale du bloc
        const cardPadX = 10;
        const cardPadY = 10;
        const labelH   = 9;   // titre section
        const sepH     = 7;   // séparateur + espace
        const urlH     = 8;   // URL texte
        const cardContentH = labelH + sepH + qrSize + 6 + urlH;
        const cardH    = cardContentH + cardPadY * 2;
        const BOTTOM_MARGIN = 20; // même visuel que la marge haute (28px - débord avatar)

        const cardX = SIDE_P - 2;
        const cardW = SIDE_W - SIDE_P * 2 + 4;
        const cardY = PAGE_H - BOTTOM_MARGIN - cardH;

        // Fond du cadran — navy légèrement différent pour créer de la profondeur
        doc.roundedRect(cardX, cardY, cardW, cardH, 8).fill('#1A2E42');
        // Bordure dorée premium
        doc.roundedRect(cardX, cardY, cardW, cardH, 8).strokeColor(ACCENT).lineWidth(0.9).stroke();

        let cy = cardY + cardPadY;

        // Titre de section
        doc.fillColor(ACCENT).font('Helvetica-Bold').fontSize(7.5);
        doc.text(T.public_profile, cardX, cy, { width: cardW, align: 'center', characterSpacing: 1.2 });
        cy += labelH + 3;

        // Séparateur court centré
        const sepInset = 28;
        doc.moveTo(cardX + sepInset, cy)
           .lineTo(cardX + cardW - sepInset, cy)
           .strokeColor(ACCENT).lineWidth(0.3).stroke();
        cy += sepH - 3;

        // QR code
        doc.image(qrBuffer, qrX, cy, { width: qrSize, height: qrSize });

        // Logo Asuka au centre du QR
        if (ASUKA_LOGO_BUFFER) {
          const logoRatio = 0.28;
          const logoSize  = Math.round(qrSize * logoRatio);
          const logoPad   = 3;
          const lx = qrX + Math.round((qrSize - logoSize) / 2);
          const ly = cy  + Math.round((qrSize - logoSize) / 2);
          doc.roundedRect(lx - logoPad, ly - logoPad, logoSize + logoPad * 2, logoSize + logoPad * 2, 3)
             .fill('#FFFFFF');
          doc.image(ASUKA_LOGO_BUFFER, lx, ly, { width: logoSize, height: logoSize });
        }

        cy += qrSize + 6;

        // URL courte
        doc.fillColor(SIDEBAR_MUTED).font('Helvetica').fontSize(6);
        doc.text(`${frontendUrl}/p/${profileSlug}`, cardX, cy, { width: cardW, align: 'center' });
      }

      // =========================================================================
      // MAIN COLUMN
      // =========================================================================
      let my = 32; // main cursor y

      // ── Main section title helper ────────────────────────────────────────────
      const TITLE_COLOR = '#1C2D40';
      const TITLE_LINE  = '#C8D8EA';
      const ACCENT_BAR_X = MAIN_X - 9; // barre d'accent verticale, dans le "gutter"
      const ACCENT_BAR_W = 3;

      const mainTitle = (label: string, icon?: SectionIcon) => {
        const iconW = 9;
        const gap   = 5;
        // Barre d'accent verticale à gauche
        doc.rect(ACCENT_BAR_X, my, ACCENT_BAR_W, 10).fill(ACCENT);
        if (icon) drawIcon(icon, MAIN_X, my);
        const textX = icon ? MAIN_X + iconW + gap : MAIN_X;
        const textW = MAIN_W - (icon ? iconW + gap : 0);
        doc.fillColor(TITLE_COLOR).font('Helvetica-Bold').fontSize(8.5);
        doc.text(label, textX, my + 1, { width: textW, characterSpacing: 1.2 });
        my += 13;
        doc.moveTo(ACCENT_BAR_X, my).lineTo(MAIN_X + MAIN_W, my).strokeColor(TITLE_LINE).lineWidth(0.7).stroke();
        my += 9;
      };

      let pageOverflow = false;
      const checkBreak = (needed: number): boolean => {
        if (!pageOverflow && my + needed > PAGE_H - 18) pageOverflow = true;
        return pageOverflow;
      };

      // ── PROFIL ────────────────────────────────────────────────────────────────
      if (!pageOverflow && bio) {
        mainTitle(T.profile, 'profile');
        doc.fillColor(MAIN_TEXT).font('Helvetica').fontSize(9);
        const bioH = doc.heightOfString(bio, { width: MAIN_W });
        doc.text(bio, MAIN_X, my, { width: MAIN_W, align: 'justify' });
        my += bioH + 12;
      }

      // ── EXPÉRIENCES ───────────────────────────────────────────────────────────
      // Timeline layout constants
      const TL_DOT_R  = 3.5;
      const TL_X      = MAIN_X - 2;          // centre x du dot de timeline
      const EXP_X     = MAIN_X + 10;         // texte décalé pour laisser place au trait
      const EXP_W     = MAIN_W - 10;
      const BADGE_W   = 70;
      const BADGE_H   = 13;

      const drawDateBadge = (text: string, bx: number, by: number) => {
        if (!text) return;
        doc.roundedRect(bx, by, BADGE_W, BADGE_H, 3).fill('#1C2D40');
        doc.fillColor('#FFFFFF').font('Helvetica').fontSize(6.5);
        doc.text(text, bx + 2, by + 3.5, { width: BADGE_W - 4, align: 'center' });
      };

      if (!pageOverflow && experiences.length > 0) {
        checkBreak(52);
        if (!pageOverflow) mainTitle(T.experience, 'experience');

        for (let ei = 0; ei < experiences.length; ei++) {
          const exp = experiences[ei];
          if (checkBreak(32)) break;
          const role  = exp.role || exp.title || '';
          const org   = exp.organization || exp.company || '';
          const isCur = exp.isCurrent || exp.currentlyWorking || exp.is_current;
          const startD = fmt(exp.startDate || exp.start_date, lang);
          const endD   = isCur ? T.present : fmt(exp.endDate || exp.end_date, lang);
          const dates  = [startD, endD].filter(Boolean).join(' – ');
          const header = org ? `${role} — ${org}` : role;

          const itemStartY = my;

          // Dot de timeline
          doc.circle(TL_X, my + TL_DOT_R, TL_DOT_R).fill(ACCENT);

          // Badge date (coin haut droit)
          drawDateBadge(dates, EXP_X + EXP_W - BADGE_W, my);

          // Titre + org
          doc.fillColor(MAIN_TEXT).font('Helvetica-Bold').fontSize(10);
          const headerH = doc.heightOfString(header, { width: EXP_W - BADGE_W - 6 });
          doc.text(header, EXP_X, my, { width: EXP_W - BADGE_W - 6 });
          my += Math.max(headerH, BADGE_H) + 3;

          // Largeur contrainte = même que le titre, pour ne pas dépasser le badge date
          const TEXT_W = EXP_W - BADGE_W - 6;

          if (!pageOverflow && exp.description) {
            doc.fillColor(MAIN_TEXT).font('Helvetica').fontSize(8.5);
            const dH = doc.heightOfString(exp.description, { width: TEXT_W });
            doc.text(exp.description, EXP_X, my, { width: TEXT_W });
            my += dH + 2;
          }

          if (!pageOverflow && exp.impact) {
            doc.fillColor(MAIN_MUTED).font('Helvetica-Oblique').fontSize(8);
            const iH = doc.heightOfString(exp.impact, { width: TEXT_W });
            doc.text(exp.impact, EXP_X, my, { width: TEXT_W });
            my += iH + 2;
          }

          if (!pageOverflow) {
            // Trait vertical de timeline de dot à bas de l'item
            if (ei < experiences.length - 1) {
              doc.moveTo(TL_X, itemStartY + TL_DOT_R * 2 + 1)
                 .lineTo(TL_X, my + 4)
                 .strokeColor(ACCENT).lineWidth(0.5).stroke();
            }
            my += 4;
            doc.moveTo(EXP_X, my).lineTo(EXP_X + EXP_W, my).strokeColor(MAIN_LINE).lineWidth(0.3).stroke();
            my += 8;
          }
        }
        if (!pageOverflow) my += 2;
      }

      // ── FORMATION ─────────────────────────────────────────────────────────────
      if (!pageOverflow && education.length > 0) {
        checkBreak(42);
        if (!pageOverflow) mainTitle(T.education, 'education');

        for (const edu of education) {
          if (checkBreak(30)) break;
          const degreeValue = edu.degree || '';
          const field   = edu.field  || '';
          const inst    = edu.institution || edu.school || '';
          const country = edu.country || '';
          const studying = edu.currentlyStudying || edu.currently_studying;
          const startD  = fmt(edu.startDate || edu.start_date, lang);
          const endD    = studying ? T.ongoing : fmt(edu.endDate || edu.end_date, lang);
          const dates   = [startD, endD].filter(Boolean).join(' – ');
          const degree  = getDegreeLabelByLang(degreeValue, lang === 'fr' ? 'fr' : 'en');
          const degree_label = [degree, field].filter(Boolean).join(', ');

          // Badge date (coin haut droit)
          drawDateBadge(dates, MAIN_X + MAIN_W - BADGE_W, my);

          doc.fillColor(MAIN_TEXT).font('Helvetica-Bold').fontSize(10);
          const dlH = doc.heightOfString(degree_label, { width: MAIN_W - BADGE_W - 6 });
          doc.text(degree_label, MAIN_X, my, { width: MAIN_W - BADGE_W - 6 });
          my += Math.max(dlH, BADGE_H) + 3;

          const subLine = [inst, country].filter(Boolean).join(', ');
          if (!pageOverflow && subLine) {
            doc.fillColor(MAIN_MUTED).font('Helvetica').fontSize(8.5);
            const eduTextW = MAIN_W - BADGE_W - 6;
            const sH = doc.heightOfString(subLine, { width: eduTextW });
            doc.text(subLine, MAIN_X, my, { width: eduTextW });
            my += sH + 3;
          }
          if (!pageOverflow) my += 6;
        }
        if (!pageOverflow) my += 2;
      }

      // ── PROJETS ───────────────────────────────────────────────────────────────
      if (!pageOverflow && portfolio.length > 0) {
        checkBreak(42);
        if (!pageOverflow) mainTitle(T.portfolio, 'portfolio');

        for (const item of portfolio) {
          if (checkBreak(28)) break;
          const title = item.title || '';
          const desc  = item.description || '';
          const url   = item.url || '';
          const tags: string[] = item.tags || [];

          // Titre du projet
          doc.fillColor(MAIN_TEXT).font('Helvetica-Bold').fontSize(10);
          const titleH = doc.heightOfString(title, { width: MAIN_W });
          doc.text(title, MAIN_X, my, { width: MAIN_W });
          my += titleH + 3;

          // Description
          if (!pageOverflow && desc) {
            doc.fillColor(MAIN_TEXT).font('Helvetica').fontSize(8.5);
            const dH = doc.heightOfString(desc, { width: MAIN_W });
            doc.text(desc, MAIN_X, my, { width: MAIN_W });
            my += dH + 3;
          }

          // Tags et URL sur la même ligne
          if (!pageOverflow && (tags.length > 0 || url)) {
            doc.fillColor(MAIN_MUTED).font('Helvetica').fontSize(7.5);
            const parts: string[] = [];
            if (tags.length > 0) parts.push(tags.map((t: string) => `#${t}`).join('  '));
            if (url) {
              const shortUrl = url.replace(/^https?:\/\/(?:www\.)?/, '').replace(/\/$/, '');
              parts.push(shortUrl.length > 40 ? shortUrl.substring(0, 38) + '…' : shortUrl);
            }
            const metaLine = parts.join('   ·   ');
            const mH = doc.heightOfString(metaLine, { width: MAIN_W });
            doc.text(metaLine, MAIN_X, my, { width: MAIN_W });
            my += mH + 3;
          }

          if (!pageOverflow) {
            my += 4;
            doc.moveTo(MAIN_X, my).lineTo(MAIN_X + MAIN_W, my).strokeColor(MAIN_LINE).lineWidth(0.3).stroke();
            my += 7;
          }
        }
        if (!pageOverflow) my += 2;
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
