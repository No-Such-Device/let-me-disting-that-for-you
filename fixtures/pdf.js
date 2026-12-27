export const notice = 'Copyright © 2026 Expert Sleepers Ltd. All rights reserved.'

// Generate small PDFs in memory so the tests exercise the real extractor
// without downloading or storing any publisher files.
export function pdf(pages, outline = []) {
  const kids = pages.map((_, i) => (4 + i * 2) + ' 0 R').join(' ')
  const objects = [
    `<< /Type /Catalog /Pages 2 0 R ${outline.length ? '/Outlines 3 0 R' : ''} >>`,
    `<< /Type /Pages /Count ${pages.length} /Kids [${kids}] /MediaBox [0 0 600 800]
      /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica
      /Encoding /WinAnsiEncoding >> >> >> >>`,
    outline.length ? '<< /Type /Outlines /First 16 0 R /Last 16 0 R /Count 3 >>' : 'null',
  ]
  for (const page of pages) {
    const stream = page.map(([x, y, text]) => `BT /F1 11 Tf ${x} ${y} Td (${text}) Tj ET\n`).join('')
    objects.push(`<< /Type /Page /Parent 2 0 R /Contents ${objects.length + 2} 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}endstream`)
  }
  objects.push(...outline)
  let source = '%PDF-1.4\n'
  const offsets = ['0000000000 65535 f ']
  for (const [i, object] of objects.entries()) {
    offsets.push(String(source.length).padStart(10, '0') + ' 00000 n ')
    source += `${i + 1} 0 obj\n${object}\nendobj\n`
  }
  const xref = source.length
  source += `xref\n0 ${offsets.length}\n${offsets.join('\n')}\ntrailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(source, 'latin1')
}

export function hardware({ model = 'disting NT', version = '1.20', copyright = notice, heading = 'Mix', footer = 'Page 4' } = {}) {
  return pdf([
    [[60, 700, 'User Manual Version ' + version]],
    [[60, 600, copyright]],
    [[60, 700, 'Table of Contents'], [60, 600, 'Mix']],
    [[60, 730, 'Granulator'], [60, 700, 'Congratulations on your purchase of the ' + model + '.'],
      [60, 650, 'Mix'], [60, 550, heading],
      [77, 510, 'Name'], [150, 510, 'Min'], [200, 510, 'Max'], [300, 510, 'Description'],
      [77, 490, 'Input'], [77, 477, 'gain'], [150, 490, '0'], [200, 490, '10'], [300, 490, 'Level'],
      [480, 45, footer]],
    [[300, 730, 'Continued description'], [77, 700, 'Delay'], [150, 700, '0'], [200, 700, '20'],
      [77, 670, 'or'], [150, 670, '0'], [200, 670, '100'],
      [60, 500, 'Control'], [77, 470, 'Ignore'], [150, 470, '0'],
      [100, 410, 'Name'], [170, 410, 'Min'], [210, 410, 'Max'], [300, 410, 'Description'],
      [60, 390, '1'], [90, 390, 'Rate'], [170, 390, '-1'], [210, 390, '1'], [300, 390, 'Speed']],
    [[480, 45, 'Page 6']],
  ], [
    '<< /Title (Granulator) /Parent 3 0 R /Dest [10 0 R /XYZ 60 745 0] /First 17 0 R /Last 18 0 R /Count 2 >>',
    '<< /Title (Mix) /Parent 16 0 R /Dest [10 0 R /XYZ 60 565 0] /Next 18 0 R >>',
    '<< /Title (Control) /Parent 16 0 R /Dest [12 0 R /XYZ 60 515 0] /Prev 17 0 R >>',
  ])
}
