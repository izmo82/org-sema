// .xlsx kapsayıcı denetimi (exceljs'e vermeden önce): zip imzası, merkezi dizin, sıkıştırma bombası, makro.
// exceljs (JSZip) her girdiyi bellekte tam açar; bildirilen boyutlara güvenilmez, her girdi sınırlı açılarak ölçülür.
import { inflateRawSync } from 'node:zlib';
import { AppError } from '../errors.ts';

/** Açılmış toplam boyut sınırı (5 MB'lık dosyanın makul açılımı çok altında kalır). */
export const MAX_UNCOMPRESSED = 64 * 1024 * 1024;
export const MAX_ENTRIES = 2000;

const LOCAL_SIG = 0x04034b50;
const CENTRAL_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;

const invalid = (): AppError => new AppError(400, 'invalidFile');

/** Yerel dosya başlığı imzası: PK\x03\x04. */
export function hasZipMagic(buf: Buffer): boolean {
  return buf.length >= 4 && buf.readUInt32LE(0) === LOCAL_SIG;
}

/**
 * Zip değilse, ZIP64/şifreli/bilinmeyen sıkıştırma içeriyorsa, makro (vbaProject) taşıyorsa, açılmış boyut ya da girdi sayısı
 * sınırı aşıyorsa ya da girdinin gerçek boyutu bildirilenden farklıysa 400 invalidFile.
 */
export function assertSafeXlsx(buf: Buffer): void {
  if (!hasZipMagic(buf)) throw invalid();
  // Merkezi dizin sonu (EOCD): sondan geriye, en çok 64 KB yorum.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) { eocd = i; break; }
  }
  if (eocd < 0) throw invalid();
  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) throw invalid(); // ZIP64
  if (count === 0 || count > MAX_ENTRIES || cdOffset + cdSize > eocd) throw invalid();

  let p = cdOffset;
  let total = 0;
  const names = new Set<string>();
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== CENTRAL_SIG) throw invalid();
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    p += 46 + nameLen + extraLen + commentLen;

    if (flags & 0x1) throw invalid(); // şifreli girdi
    if (compSize === 0xffffffff || size === 0xffffffff || localOffset === 0xffffffff) throw invalid();
    // Makro (.xlsm içeriği). Yazıcı ayarı gibi diğer ikili parçalar okunmaz, reddedilmez.
    if (/(^|\/)vbaProject\.bin$/i.test(name) || /^\/?xl\/macrosheets\//i.test(name)) throw invalid();
    names.add(name.replace(/^\//, ''));
    total += size;
    if (total > MAX_UNCOMPRESSED) throw invalid();

    // Girdinin verisi: yerel başlıktan sonra.
    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== LOCAL_SIG) throw invalid();
    const dataStart = localOffset + 30 + buf.readUInt16LE(localOffset + 26) + buf.readUInt16LE(localOffset + 28);
    if (dataStart + compSize > buf.length) throw invalid();
    const data = buf.subarray(dataStart, dataStart + compSize);
    if (method === 0) {
      if (compSize !== size) throw invalid();
    } else if (method === 8) {
      let out: Buffer;
      try {
        out = inflateRawSync(data, { maxOutputLength: Math.max(1, size) });
      } catch {
        throw invalid(); // bildirilenden büyük açılıyor ya da bozuk
      }
      if (out.length !== size) throw invalid();
    } else {
      throw invalid();
    }
  }
  if (!names.has('[Content_Types].xml') || !names.has('xl/workbook.xml')) throw invalid();
}
