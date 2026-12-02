/**
 * Camera RAW formats LibRaw opens, by file extension. LibRaw itself recognises
 * the format by content; the extension only decides that a file goes to the
 * RAW worker and that the file pickers offer it.
 *
 * Not listed: .gpr (GoPro, needs the GPR SDK), .rwz (Rawzor), .braw/.r3d
 * (video RAW). JPEG-compressed DNG (some phones) needs libjpeg, which our
 * LibRaw build leaves out, so such files fail with «Не открылось».
 */
export const RAW_FORMATS: Readonly<Record<string, string>> = {
  '3fr': 'Hasselblad',
  ari: 'ARRI',
  arw: 'Sony',
  bay: 'Casio',
  cap: 'Phase One',
  cr2: 'Canon',
  cr3: 'Canon',
  crw: 'Canon',
  dcr: 'Kodak',
  dcs: 'Kodak',
  dng: 'Adobe DNG (Leica, Pentax, Ricoh, смартфоны…)',
  drf: 'Kodak',
  eip: 'Phase One',
  erf: 'Epson',
  fff: 'Hasselblad / Imacon',
  iiq: 'Phase One',
  k25: 'Kodak',
  kdc: 'Kodak',
  mdc: 'Minolta',
  mef: 'Mamiya',
  mos: 'Leaf',
  mrw: 'Minolta',
  nef: 'Nikon',
  nrw: 'Nikon',
  orf: 'Olympus / OM System',
  ori: 'Olympus',
  pef: 'Pentax',
  ptx: 'Pentax',
  pxn: 'Logitech',
  qtk: 'Apple QuickTake',
  raf: 'Fujifilm',
  raw: 'Panasonic / Leica',
  rdc: 'Ricoh / Digital Dream',
  rw2: 'Panasonic',
  rwl: 'Leica',
  sr2: 'Sony',
  srf: 'Sony',
  srw: 'Samsung',
  sti: 'Sinar',
  x3f: 'Sigma',
};

export const RAW_EXTENSIONS: readonly string[] = Object.keys(RAW_FORMATS);

const RAW_RE = new RegExp(`\\.(${RAW_EXTENSIONS.join('|')})$`, 'i');

/** True for a file name with a RAW extension, in any case. */
export const isRawName = (name: string): boolean => RAW_RE.test(name);

/** The accept= of the file inputs: JPG/PNG/WebP/HEIC plus every RAW extension. */
export const FILE_ACCEPT = [
  'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif',
  '.jpg', '.jpeg', '.heic', '.heif',
  ...RAW_EXTENSIONS.map((e) => `.${e}`),
].join(',');
