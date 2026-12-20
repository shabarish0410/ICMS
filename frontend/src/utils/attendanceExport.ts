import type { FileContent, Row, Sheet } from 'write-excel-file/browser';
import type {
  MonthlyReportResponse,
  DailyReportResponse,
  SubjectAttendanceSummary,
} from '@/types';
import {
  escapeCsvCell,
  sanitizeFilename,
  sanitizeSpreadsheetCell,
} from '@/lib/sanitize';

// ─── Helpers ─────────────────────────────────────────────────────────────────

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function csvRow(cells: unknown[]): string {
  return cells.map((c) => `"${escapeCsvCell(c)}"`).join(',');
}

function toSafeSheetRows(rows: unknown[][]): Row[] {
  return rows.map((row) => row.map((cell) => sanitizeSpreadsheetCell(cell)));
}

const MONTH_NAMES = [
  '', 'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

// ─── CSV: Daily Report ────────────────────────────────────────────────────────

export function exportDailyReportCSV(
  report: DailyReportResponse,
  filters: { section?: string; subject?: string }
) {
  const header = csvRow([
    'Student ID', 'IC Number', 'Student Name', 'Section', 'Subject',
    'Date', 'Session ID', 'Status', 'Present Time (IST)',
  ]);

  const dataRows = report.rows.map((row) =>
    csvRow([
      row.student_id,
      row.ic_number,
      row.student_name,
      row.section,
      row.subject_name,
      row.date_display,
      row.session_id,
      row.status,
      row.present_time || '--',
    ])
  );

  const csv = [header, ...dataRows].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const section = filters.section ? `_${sanitizeFilename(filters.section)}` : '';
  const subject = filters.subject ? `_${sanitizeFilename(filters.subject)}` : '';
  downloadBlob(
    blob,
    `${sanitizeFilename(`ICMS_Daily_Attendance${section}${subject}_${report.date}`)}.csv`
  );
}

// ─── CSV: Monthly Report ─────────────────────────────────────────────────────

export function exportMonthlyReportCSV(report: MonthlyReportResponse) {
  const { active_dates, rows, month, year, section, subject } = report;
  const monthName = MONTH_NAMES[month] || String(month);

  const dateHeaders = active_dates.map((d) => {
    const [y, m, day] = d.split('-');
    const dt = new Date(Number(y), Number(m) - 1, Number(day));
    return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
  });

  const header = csvRow([
    'Student Name', 'IC Number', 'Section',
    ...dateHeaders,
    'Present', 'Absent', 'Total Sessions', 'Percentage',
  ]);

  const dataRows = rows.map((row) => {
    const dayCells = active_dates.map((d) => {
      const cell = row.days[d];
      if (!cell) return '--';
      if (cell.status === 'NO_SESSION') return '--';
      if (cell.status === 'PRESENT') return 'P';
      if (cell.status === 'ABSENT') return 'A';
      return 'P/A';
    });
    return csvRow([
      row.student_name,
      row.ic_number,
      row.section,
      ...dayCells,
      row.present,
      row.absent,
      row.applicable_sessions,
      `${row.percentage.toFixed(2)}%`,
    ]);
  });

  const csv = [header, ...dataRows].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const sec = section ? `_${sanitizeFilename(section)}` : '';
  const sub = subject ? `_${sanitizeFilename(subject)}` : '';
  downloadBlob(
    blob,
    `${sanitizeFilename(`ICMS_Attendance${sec}${sub}_${monthName}_${year}`)}.csv`
  );
}

// ─── Excel: Monthly Report ───────────────────────────────────────────────────

export async function exportMonthlyReportExcel(
  report: MonthlyReportResponse,
  subjects: SubjectAttendanceSummary[]
) {
  const writeXlsxFile = (await import('write-excel-file/browser')).default;
  const { active_dates, rows, month, year, section, subject, summary, sessions_by_date } = report;
  const monthName = MONTH_NAMES[month] || String(month);

  const dateHeaders = active_dates.map((d) => {
    const [y, m, day] = d.split('-');
    const dt = new Date(Number(y), Number(m) - 1, Number(day));
    return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
  });

  const matrixHeader = [
    'Student Name', 'IC Number', 'Section',
    ...dateHeaders,
    'Present', 'Absent', 'Total Sessions', 'Percentage',
  ];

  const matrixRows = rows.map((row) => {
    const dayCells = active_dates.map((d) => {
      const cell = row.days[d];
      if (!cell || cell.status === 'NO_SESSION') return '--';
      if (cell.status === 'PRESENT') return `P${cell.present_time ? ` ${cell.present_time}` : ''}`;
      if (cell.status === 'ABSENT') return 'A';
      return 'P/A';
    });
    return [
      row.student_name,
      row.ic_number,
      row.section,
      ...dayCells,
      row.present,
      row.absent,
      row.applicable_sessions,
      `${row.percentage.toFixed(2)}%`,
    ];
  });

  const summaryData: unknown[][] = [
    ['Report', `${monthName} ${year} Attendance Report`],
    ['Section', section || 'All'],
    ['Subject', subject || 'All'],
    ['Generated At', new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })],
    [],
    ['Metric', 'Value'],
    ['Total Students', summary.total_students],
    ['Total Sessions', summary.total_sessions],
    ['Total Present Records', summary.total_present],
    ['Total Absent Records', summary.total_absent],
    ['Average Attendance %', `${summary.avg_percentage.toFixed(2)}%`],
    [],
    ['Student Summary', '', '', ''],
    ['Student Name', 'IC Number', 'Present', 'Absent', 'Total Sessions', 'Percentage'],
    ...rows.map((r) => [
      r.student_name, r.ic_number, r.present, r.absent, r.applicable_sessions,
      `${r.percentage.toFixed(2)}%`,
    ]),
  ];

  const sessionRows: unknown[][] = [
    ['Date', 'Subject', 'Section', 'Session ID', 'Student Name', 'IC Number', 'Status', 'Present Time (IST)'],
  ];

  for (const d of active_dates) {
    const daySessions = sessions_by_date[d] || [];
    for (const sess of daySessions) {
      for (const row of rows) {
        const cell = row.days[d];
        if (!cell) continue;
        const sessCell = cell.sessions.find((s) => s.session_id === sess.id);
        if (!sessCell) continue;
        const [y, m, day] = d.split('-');
        const dt = new Date(Number(y), Number(m) - 1, Number(day));
        const dateDisplay = dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
        sessionRows.push([
          dateDisplay,
          sess.subject_name,
          sess.section || '',
          sess.id,
          row.student_name,
          row.ic_number,
          sessCell.status,
          sessCell.present_time || '--',
        ]);
      }
    }
  }

  const subjectData: unknown[][] = [
    ['Subject', 'Present', 'Absent', 'Total Sessions', 'Attendance %'],
    ...subjects.map((s) => [s.subject, s.present, s.absent, s.total, `${s.percentage.toFixed(2)}%`]),
  ];

  const sheets: Sheet<FileContent>[] = [
    { sheet: 'Monthly Attendance', data: toSafeSheetRows([matrixHeader, ...matrixRows]) },
    { sheet: 'Summary', data: toSafeSheetRows(summaryData) },
    { sheet: 'Session Details', data: toSafeSheetRows(sessionRows) },
    { sheet: 'Subject Summary', data: toSafeSheetRows(subjectData) },
  ];

  const sec = section ? `_${sanitizeFilename(section)}` : '';
  const sub = subject ? `_${sanitizeFilename(subject)}` : '';
  const filename = `${sanitizeFilename(`ICMS_Attendance${sec}${sub}_${monthName}_${year}`)}.xlsx`;
  const blob = await writeXlsxFile(sheets).toBlob();
  downloadBlob(blob, filename);
}

// ─── Excel: Daily Report ─────────────────────────────────────────────────────

export async function exportDailyReportExcel(report: DailyReportResponse) {
  const writeXlsxFile = (await import('write-excel-file/browser')).default;

  const header = [
    'Student ID', 'IC Number', 'Student Name', 'Section', 'Subject',
    'Date', 'Session ID', 'Status', 'Present Time (IST)',
  ];

  const dataRows = report.rows.map((row) => [
    row.student_id,
    row.ic_number,
    row.student_name,
    row.section,
    row.subject_name,
    row.date_display,
    row.session_id,
    row.status,
    row.present_time || '--',
  ]);

  const blob = await writeXlsxFile(toSafeSheetRows([header, ...dataRows]), {
    sheet: 'Daily Attendance',
  }).toBlob();
  downloadBlob(blob, `${sanitizeFilename(`ICMS_Daily_Attendance_${report.date}`)}.xlsx`);
}
