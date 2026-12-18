function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function downloadSpreadsheet(
  filename: string,
  headers: string[],
  rows: (string | number | boolean)[][],
  format: 'csv' | 'tsv' = 'csv',
): void {
  const delimiter = format === 'tsv' ? '\t' : ',';
  const lines = [
    headers.map((h) => (format === 'csv' ? escapeCsvCell(h) : String(h).replace(/\t/g, ' '))).join(delimiter),
    ...rows.map((row) =>
      row
        .map((cell) =>
          format === 'csv' ? escapeCsvCell(cell) : String(cell ?? '').replace(/\t|\n/g, ' '),
        )
        .join(delimiter),
    ),
  ];

  const bom = '\uFEFF';
  const blob = new Blob([bom + lines.join('\n')], {
    type: format === 'tsv' ? 'text/tab-separated-values;charset=utf-8;' : 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
