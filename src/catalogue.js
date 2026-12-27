export const base = 'https://www.expert-sleepers.co.uk/'

// Order here breaks search ties. Each manual owns its product filters.
function manual(id, name, source) {
  return { id, products: [{ id, name }], ...source }
}

function hardware(id, name, listing, prefix) {
  return manual(id, name, {
    type: 'pdf',
    listing: base + listing,
    path: 'downloads/manuals/' + prefix + '_user_manual_{version}.pdf',
  })
}

function fixed(id, name, stem = id) {
  return manual(id, name, {
    type: 'pdf',
    listing: base + stem + '.html',
    path: 'downloads/manuals/' + stem + '_manual.pdf',
  })
}

function software(id, name, stem) {
  return manual(id, name, {
    type: 'pdf',
    listing: base + 'downloads.html',
    path: 'downloads/' + stem + '_{version}_manual.pdf',
  })
}

function web(id, name, ...paths) {
  return manual(id, name, { type: 'web', pages: paths.map(path => base + path) })
}

export const catalogue = [
  hardware('disting-nt', 'disting NT', 'distingNTfirmwareupdates.html', 'disting_NT'),
  hardware('disting-ex', 'disting EX', 'distingEXfirmwareupdates.html', 'disting_EX'),
  hardware('disting-mk4', 'disting mk4', 'distingfirmwareupdates.html', 'disting'),
  hardware('fh-2', 'FH-2', 'fh2firmware.html', 'fh2'),
  hardware('general-cv', 'General CV', 'generalcvfirmwareupdates.html', 'GeneralCV'),
  hardware('ntx-8cv', 'NTX-8CV', 'ntx8cvfirmwareupdates.html', 'NTX-8CV'),
  hardware('fh-1', 'FH-1', 'fh1firmware.html', 'fh1'),
  hardware('forever', 'Forever', 'foreverfirmwareupdates.html', 'forever'),
  hardware('es-9', 'ES-9', 'es9firmware.html', 'es9'),
  hardware('cvm-8', 'CVM-8', 'cvm8firmwareupdates.html', 'cvm-8'),

  fixed('es-10', 'ES-10', 'es10'),
  fixed('aloysius', 'Aloysius'),
  fixed('amelia', 'Amelia'),
  fixed('beatrix', 'Beatrix'),
  fixed('cicely', 'Cicely'),
  fixed('ivo', 'Ivo'),
  fixed('lorelei', 'Lorelei'),
  fixed('otterley', 'Otterley'),
  fixed('pandora', 'Pandora'),
  fixed('persephone', 'Persephone'),

  software('silent-way', 'Silent Way', 'manuals/silentway'),
  software('augustus-loop', 'Augustus Loop', 'augustusloop'),
  software('crossfade-loop-synth', 'Crossfade Loop Synth', 'xfadelooper'),
  software('oomingmak', 'Oomingmak', 'oomingmak'),
  software('spectral-conquest', 'Spectral Conquest', 'spectralconquest'),
  software('little-spacey', 'Little Spacey', 'littlespacey'),
  software('warbler', 'Warbler', 'warbler'),
  software('usamo-plugin', 'USAMO plug-in', 'manuals/usamo'),
  software('meringue', 'Meringue', 'meringue'),
  software('latency-fixer', 'Latency Fixer', 'latencyfixer'),

  web('disting-mk3', 'disting mk3', 'distingmk3usermanual.html',
    'distingmk3algorithms.html', 'distingmk3sdplayback.html', 'distingmk3calibration.html'),
  web('disting-mk2', 'disting mk2', 'distingmk2usermanual.html'),
  web('es-8', 'ES-8', 'es8usermanual.html'),
  web('fhx-1', 'FHX-1', 'fhx1usermanual.html'),
  web('fhx-8cv', 'FHX-8CV', 'fhx8cvusermanual.html'),
  web('fhx-8gt', 'FHX-8GT', 'fhx8gtusermanual.html'),
  web('es-1', 'ES-1', 'es1usermanual.html'),
  web('es-3', 'ES-3', 'es3usermanual.html'),
  web('es-4', 'ES-4', 'es4usermanual.html'),
  web('es-40', 'ES-40', 'es40usermanual.html'),
  web('es-5', 'ES-5', 'es5usermanual.html'),
  web('es-6', 'ES-6', 'es6usermanual.html'),
  web('es-7', 'ES-7', 'es7usermanual.html'),
  web('esx-4cv', 'ESX-4CV', 'esx4cvusermanual.html'),
  web('esx-8cv', 'ESX-8CV', 'esx8cvusermanual.html'),
  web('esx-8gt', 'ESX-8GT', 'esx8gtusermanual.html'),
  web('esx-8md', 'ESX-8MD', 'esx8mdusermanual.html'),
  web('little-mikey', 'Little Mikey', 'littlemikeyusermanual.html'),
  web('usamo', 'USAMO', 'usamousermanual.html'),
  web('minky-starshine', 'Minky Starshine', 'minkystarshine/manual/'),
  web('silent-way-vcv', 'Silent Way for VCV Rack', 'vcvrack_silentway.html#manual'),
  web('encoders-vcv', 'Encoders for VCV Rack', 'vcvrack_encoders.html'),
]
