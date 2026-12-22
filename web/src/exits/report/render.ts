// PDF üretimi (2026-12-22): pdfmake ve Archivo yazı tipleri yalnız düğmeye basılınca dinamik import ile yüklenir (ana
// pakete girmez). Yazı tipleri aynı kökten (Vite varlığı) çekilir; pdfmake'in URL erişimi yalnız aynı köke izinli
// (setUrlAccessPolicy). WebAssembly ve eval kullanılmaz: CSP (`script-src 'self'`) değişmez. Saf değil; e2e ile sınanır.
import type { ExitReport } from './model.ts';

let ready: Promise<typeof import('pdfmake/build/pdfmake')> | null = null;

async function loadPdfMake() {
  const [pdfMake, regular, semi, bold] = await Promise.all([
    import('pdfmake/build/pdfmake'),
    import('@expo-google-fonts/archivo/400Regular/Archivo_400Regular.ttf?url'),
    import('@expo-google-fonts/archivo/600SemiBold/Archivo_600SemiBold.ttf?url'),
    import('@expo-google-fonts/archivo/700Bold/Archivo_700Bold.ttf?url'),
  ]);
  const lib = (pdfMake as unknown as { default?: typeof pdfMake }).default ?? pdfMake;
  const abs = (u: string) => new URL(u, window.location.href).href;
  lib.setUrlAccessPolicy((url) => new URL(url).origin === window.location.origin);
  lib.addFonts({
    Archivo: { normal: abs(regular.default), bold: abs(bold.default), italics: abs(regular.default), bolditalics: abs(bold.default) },
    ArchivoSemi: { normal: abs(semi.default), bold: abs(bold.default), italics: abs(semi.default), bolditalics: abs(bold.default) },
  });
  return lib;
}

export async function renderReportPdf(report: ExitReport, photos: ReadonlyMap<string, string>): Promise<Blob> {
  ready ??= loadPdfMake().catch((e: unknown) => { ready = null; throw e; });
  const [lib, { buildReportDoc }] = await Promise.all([ready, import('./doc.ts')]);
  return lib.createPdf(buildReportDoc(report, photos)).getBlob();
}
