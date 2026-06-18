import ExcelJS from 'exceljs';
import path from 'path';
import fs from 'fs';

/* ─── Helpers ─────────────────────────────────────────────────────────────── */

function fmtDate(d: Date | string): string {
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(dt.getDate())}/${p(dt.getMonth() + 1)}/${dt.getFullYear()} ${p(dt.getHours())}:${p(dt.getMinutes())}`;
}

function makeBar(pct: number, len = 20): string {
  const n = Math.max(0, Math.min(len, Math.round((pct / 100) * len)));
  return '█'.repeat(n) + '░'.repeat(len - n);
}

export function sanitizeFilename(s: string): string {
  return (s || 'sondage').replace(/[\\/:*?"<>|\r\n]/g, '_').replace(/\s+/g, '_').trim().slice(0, 50) || 'sondage';
}

/* ─── Style constants ─────────────────────────────────────────────────────── */

const FILL = {
  blue:       { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E40AF' } } as ExcelJS.Fill,
  blueDark:   { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } } as ExcelJS.Fill,
  green:      { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF059669' } } as ExcelJS.Fill,
  stripe:     { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF9FAFB' } } as ExcelJS.Fill,
  white:      { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } } as ExcelJS.Fill,
  subHead:    { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF6FF' } } as ExcelJS.Fill,
};

const BORDER: Partial<ExcelJS.Borders> = {
  top:    { style: 'thin', color: { argb: 'FFE5E7EB' } },
  bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } },
  left:   { style: 'thin', color: { argb: 'FFE5E7EB' } },
  right:  { style: 'thin', color: { argb: 'FFE5E7EB' } },
};

function applyBorder(cell: ExcelJS.Cell) {
  cell.border = BORDER as ExcelJS.Borders;
}

/* ─── Types ───────────────────────────────────────────────────────────────── */

export interface QuestionStat {
  id: string;
  text_fr: string;
  text_en: string;
  options: { label: string; count: number; percentage: number }[];
  answered: number;
}

export interface SurveyExportData {
  survey: any;
  responses: any[];
  stats: {
    total: number;
    totalXP: number;
    lastResponse: string | Date | null;
    byQuestion: QuestionStat[];
  };
}

/* ─── Main generator ──────────────────────────────────────────────────────── */

export async function generateSurveyXlsx(data: SurveyExportData): Promise<ExcelJS.Workbook> {
  const { survey, responses, stats } = data;

  const questions: any[] = (survey.questions ?? []).map((q: any, qi: number) => ({
    ...q,
    _key: q.id ?? String(q._id ?? qi),
    _label: (q.text_fr || q.text_en || `Q${qi + 1}`).slice(0, 50),
  }));

  const highPerf = responses.length > 10000;

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Asuka Platform';
  wb.created = new Date();
  wb.modified = new Date();

  /* ── Sheet 1: Réponses brutes ─────────────────────────────────────────── */

  const ws1 = wb.addWorksheet('Réponses brutes', {
    views: [{ state: 'frozen', ySplit: 1 }],
    properties: { tabColor: { argb: 'FF1E40AF' } },
  });

  // Define columns (cast needed: ExcelJS Column type requires full instance, partial ok at runtime)
  const cols = [
    { header: 'Date',       key: 'date',       width: 18 },
    { header: 'Répondant',  key: 'respondent', width: 26 },
    { header: 'Email',      key: 'email',      width: 32 },
    { header: 'Téléphone',  key: 'phone',      width: 16 },
    ...questions.map((q: any, qi: number) => ({
      header: q._label,
      key: `q_${qi}`,
      width: Math.min(35, Math.max(15, Math.ceil(q._label.length / 2.5))),
    })),
  ];
  ws1.columns = cols as any;

  // Style header row
  const hRow = ws1.getRow(1);
  hRow.height = 28;
  hRow.eachCell({ includeEmpty: true }, (cell) => {
    cell.fill = FILL.blue;
    cell.font  = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11, name: 'Calibri' };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: false };
    cell.border = {
      top:    { style: 'medium', color: { argb: 'FF1E3A8A' } },
      bottom: { style: 'medium', color: { argb: 'FF1E3A8A' } },
      left:   { style: 'thin',   color: { argb: 'FF1E3A8A' } },
      right:  { style: 'thin',   color: { argb: 'FF1E3A8A' } },
    };
  });

  // Auto filter
  ws1.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };

  // Data rows
  for (let ri = 0; ri < responses.length; ri++) {
    const r = responses[ri];
    const bg = ri % 2 === 1 ? FILL.stripe : FILL.white;

    const name = r.userName ||
      ((r.respondent_firstname || r.respondent_name)
        ? `${r.respondent_firstname ?? ''} ${r.respondent_name ?? ''}`.trim()
        : (r.ip_hash ?? 'Anonyme'));

    const rowData: Record<string, any> = {
      date:      fmtDate(r.createdAt),
      respondent: name,
      email:     r.userEmail || r.respondent_email || '',
      phone:     r.respondent_phone || '',
    };
    questions.forEach((q: any, qi: number) => {
      rowData[`q_${qi}`] = r.answers[q._key] || '';
    });

    const row = ws1.addRow(rowData);
    row.height = 18;
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.fill = bg;
      cell.font = { size: 10, name: 'Calibri' };
      cell.alignment = { vertical: 'middle', horizontal: 'left' };
      cell.border = BORDER as ExcelJS.Borders;
    });
  }

  /* ── Sheet 2: Synthèse ────────────────────────────────────────────────── */

  const ws2 = wb.addWorksheet('Synthèse', {
    properties: { tabColor: { argb: 'FF059669' } },
  });

  ws2.columns = [
    { width: 36 },
    { width: 24 },
    { width: 10 },
    { width: 10 },
  ] as any;

  let row = 1;

  // Logo
  const logoPath = path.resolve(process.cwd(), '../frontend/src/assets/asuka-logo.png');
  if (fs.existsSync(logoPath)) {
    try {
      const logoId = wb.addImage({ filename: logoPath, extension: 'png' });
      ws2.addImage(logoId, {
        tl: { col: 0, row: 0 } as any,
        ext: { width: 148, height: 48 },
      });
      row = 4;
    } catch { /* skip logo on error */ }
  }

  // ── Title block ──
  const r_title = ws2.getRow(row);
  r_title.height = 34;
  const c_title = r_title.getCell(1);
  c_title.value = 'RAPPORT DE SONDAGE';
  c_title.font = { bold: true, size: 17, color: { argb: 'FF1E40AF' }, name: 'Calibri' };
  c_title.alignment = { vertical: 'middle' };
  ws2.mergeCells(row, 1, row, 4);
  row++;

  const r_name = ws2.getRow(row);
  r_name.height = 22;
  const c_name = r_name.getCell(1);
  c_name.value = survey.title_fr || survey.title_en || 'Sans titre';
  c_name.font = { bold: true, size: 13, color: { argb: 'FF374151' } };
  ws2.mergeCells(row, 1, row, 4);
  row++;
  row++; // spacer

  // ── Stats summary ──
  const statsRows: [string, string | number][] = [
    ['Total réponses',  stats.total],
    ['XP distribués',   stats.totalXP],
    ['Dernière réponse', stats.lastResponse ? fmtDate(stats.lastResponse as any) : 'Aucune'],
    ['Exporté le',      fmtDate(new Date())],
  ];
  statsRows.forEach(([label, value]) => {
    const r_s = ws2.getRow(row);
    r_s.height = 19;
    r_s.getCell(1).value = label;
    r_s.getCell(1).font = { bold: true, size: 10, color: { argb: 'FF6B7280' } };
    r_s.getCell(2).value = value;
    r_s.getCell(2).font = { bold: true, size: 10, color: { argb: 'FF111827' } };
    row++;
  });
  row++; row++; // spacers

  // ── Per-question breakdown ──
  stats.byQuestion.forEach((q, qi) => {
    // Question header (blue band)
    const r_qh = ws2.getRow(row);
    r_qh.height = 26;
    // fill all 4 cells before merge
    for (let c = 1; c <= 4; c++) {
      const cell = r_qh.getCell(c);
      cell.fill = FILL.blue;
      applyBorder(cell);
    }
    const c_qh = r_qh.getCell(1);
    c_qh.value = `Q${qi + 1} — ${q.text_fr || q.text_en}`;
    c_qh.font = { bold: true, size: 11, color: { argb: 'FFFFFFFF' }, name: 'Calibri' };
    c_qh.alignment = { vertical: 'middle', indent: 1 };
    ws2.mergeCells(row, 1, row, 4);
    row++;

    // Sub-header
    const r_sh = ws2.getRow(row);
    r_sh.height = 17;
    ['Option', highPerf ? 'Répart.' : 'Répartition', '%', 'Rép.'].forEach((h, ci) => {
      const cell = r_sh.getCell(ci + 1);
      cell.value = h;
      cell.font = { bold: true, size: 9, color: { argb: 'FF374151' } };
      cell.fill = FILL.subHead;
      cell.alignment = { horizontal: ci === 0 ? 'left' : 'center', vertical: 'middle' };
      applyBorder(cell);
    });
    row++;

    q.options.forEach((opt, oi) => {
      const bg = oi % 2 === 1 ? FILL.stripe : FILL.white;
      const r_opt = ws2.getRow(row);
      r_opt.height = 17;

      // Col A: Label
      const cA = r_opt.getCell(1);
      cA.value = opt.label;
      cA.font = { size: 10 };
      cA.fill = bg;
      cA.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      applyBorder(cA);

      // Col B: Bar or plain %
      const cB = r_opt.getCell(2);
      if (highPerf) {
        cB.value = opt.percentage;
        cB.numFmt = '0.0"%"';
        cB.font = { size: 10 };
      } else {
        cB.value = makeBar(opt.percentage);
        cB.font = { size: 9, name: 'Courier New', color: { argb: opt.percentage >= 50 ? 'FF1E40AF' : 'FF6B7280' } };
      }
      cB.fill = bg;
      cB.alignment = { vertical: 'middle', horizontal: 'left' };
      applyBorder(cB);

      // Col C: Percentage
      const cC = r_opt.getCell(3);
      cC.value = `${opt.percentage}%`;
      cC.font = { bold: opt.percentage >= 50, size: 10, color: { argb: opt.percentage >= 50 ? 'FF1E40AF' : 'FF374151' } };
      cC.fill = bg;
      cC.alignment = { vertical: 'middle', horizontal: 'center' };
      applyBorder(cC);

      // Col D: Count
      const cD = r_opt.getCell(4);
      cD.value = opt.count;
      cD.font = { size: 10, color: { argb: 'FF6B7280' } };
      cD.fill = bg;
      cD.alignment = { vertical: 'middle', horizontal: 'center' };
      applyBorder(cD);

      row++;
    });

    row++; // spacer between questions
  });

  row++; // extra spacer

  // ── Summary table ──
  const r_st = ws2.getRow(row);
  r_st.height = 26;
  for (let c = 1; c <= 4; c++) {
    const cell = r_st.getCell(c);
    cell.fill = FILL.green;
    applyBorder(cell);
  }
  const c_st = r_st.getCell(1);
  c_st.value = 'TABLEAU RÉCAPITULATIF';
  c_st.font = { bold: true, size: 12, color: { argb: 'FFFFFFFF' } };
  c_st.alignment = { vertical: 'middle', indent: 1 };
  ws2.mergeCells(row, 1, row, 4);
  row++;

  const r_sumh = ws2.getRow(row);
  r_sumh.height = 20;
  ['Question', 'Nb réponses', 'Top réponse', 'Score top'].forEach((h, ci) => {
    const cell = r_sumh.getCell(ci + 1);
    cell.value = h;
    cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    cell.fill = FILL.blue;
    cell.alignment = { horizontal: ci === 0 ? 'left' : 'center', vertical: 'middle' };
    applyBorder(cell);
  });
  row++;

  stats.byQuestion.forEach((q, qi) => {
    const top = q.options.reduce(
      (best, o) => (o.count > (best?.count ?? -1) ? o : best),
      q.options[0] as typeof q.options[0] | null
    );
    const bg = qi % 2 === 1 ? FILL.stripe : FILL.white;
    const r_sum = ws2.getRow(row);
    r_sum.height = 18;

    const vals: (string | number)[] = [
      (q.text_fr || q.text_en || `Q${qi + 1}`).slice(0, 60),
      q.answered,
      top?.label ?? '—',
      top ? `${top.percentage}%` : '—',
    ];
    vals.forEach((v, ci) => {
      const cell = r_sum.getCell(ci + 1);
      cell.value = v;
      cell.font = { size: 10 };
      cell.fill = bg;
      cell.alignment = { vertical: 'middle', horizontal: ci === 0 ? 'left' : 'center' };
      applyBorder(cell);
    });
    row++;
  });

  return wb;
}
