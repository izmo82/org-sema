# Karar Kayıtları (ADR)

## ADR-001: Yığın
Durum: kabul. Önceki projelerdeki yığın kullanılır: Node 22 + TypeScript, Fastify, PostgreSQL, Vite + React, Zod, Vitest, pnpm monorepo. Gerekçe: ekip deneyimi, hazır kalıplar (oturum, denetim, migrasyon).

## ADR-002: Kendi şema bileşeni
Durum: kabul (spec §11). Yerleşim d3-hierarchy, çizim React + Motion, sürükle-bırak dnd-kit. React Flow ve hazır org chart bileşenleri elendi: sürükle-bırak ve yeniden düzen animasyonu yine özel kod gerektirir, hareket kalitesi sınırlı kalır.

## ADR-003: Senaryo = işlem günlüğü
Durum: kabul (spec §5). Senaryo, canlı tablolara dokunmayan bir değişiklik işlemleri listesidir. Canlı tablolara yalnız `approve` işleminde, tek transaction içinde yazılır. Gerekçe: geri alınabilirlik, fark şeridi, çakışma tespiti.

## ADR-004: Para kuruş, efor baz puan
Durum: kabul. Para kuruş cinsinden tamsayıdır (`Number.isSafeInteger`); efor baz puan tamsayıdır (%100 = 10000, kişi başına toplam tam 10000). Gerekçe: kayan nokta yuvarlama hatası olmaz, toplamlar tam tutar.
