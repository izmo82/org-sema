import { z } from 'zod';
import { isMicroRate } from './money.ts';

export interface TaxBracket {
  /** Kümülatif matrah üst sınırı (kuruş); null = sonsuz (yalnız son dilim). */
  upTo: number | null;
  rate: number;
}

export interface PayrollParams {
  year: number;
  /** Aylık brüt asgari ücret (kuruş). */
  minWageGross: number;
  /** Prime esas kazanç tavanı = minWageGross × çarpan. */
  sgkCeilingMultiplier: number;
  employee: { sgk: number; unemployment: number };
  employer: { sgk: number; incentivePoints: number; unemployment: number };
  sgdp: { employee: number; employer: number };
  stampTaxRate: number;
  incomeTaxBrackets: TaxBracket[];
  /** Asgari ücret gelir vergisi + damga vergisi istisnası. */
  minWageExemption: boolean;
  verified: boolean;
  sourceNote: string;
}

const rate = z
  .number()
  .min(0)
  .max(1)
  .refine(isMicroRate, { message: 'Oran en çok 6 ondalık basamak olmalı' });

const kurus = z.number().int().positive().refine(Number.isSafeInteger, { message: 'Tutar güvenli tamsayı olmalı' });

const bracket = z.object({ upTo: kurus.nullable(), rate });

export const payrollParamsSchema: z.ZodType<PayrollParams> = z
  .object({
    year: z.number().int().min(2000).max(2200),
    minWageGross: kurus,
    sgkCeilingMultiplier: z
      .number()
      .positive()
      .max(1000)
      .refine(isMicroRate, { message: 'Çarpan en çok 6 ondalık basamak olmalı' }),
    employee: z.object({ sgk: rate, unemployment: rate }),
    employer: z.object({ sgk: rate, incentivePoints: rate, unemployment: rate }),
    sgdp: z.object({ employee: rate, employer: rate }),
    stampTaxRate: rate,
    incomeTaxBrackets: z.array(bracket).min(1),
    minWageExemption: z.boolean(),
    verified: z.boolean(),
    sourceNote: z.string(),
  })
  .superRefine((p, ctx) => {
    if (p.employee.sgk + p.employee.unemployment > 1) {
      ctx.addIssue({ code: 'custom', path: ['employee'], message: 'İşçi kesintileri toplamı %100’ü aşamaz' });
    }
    if (p.employer.incentivePoints > p.employer.sgk) {
      ctx.addIssue({ code: 'custom', path: ['employer', 'incentivePoints'], message: 'Teşvik puanı işveren SGK oranını aşamaz' });
    }
    const bs = p.incomeTaxBrackets;
    let prev = 0;
    bs.forEach((b, i) => {
      const last = i === bs.length - 1;
      if (last && b.upTo !== null) {
        ctx.addIssue({ code: 'custom', path: ['incomeTaxBrackets', i, 'upTo'], message: 'Son dilim sınırsız (null) olmalı' });
      }
      if (!last) {
        if (b.upTo === null) {
          ctx.addIssue({ code: 'custom', path: ['incomeTaxBrackets', i, 'upTo'], message: 'Yalnız son dilim sınırsız olabilir' });
        } else if (b.upTo <= prev) {
          ctx.addIssue({ code: 'custom', path: ['incomeTaxBrackets', i, 'upTo'], message: 'Dilim sınırları artan olmalı' });
        } else {
          prev = b.upTo;
        }
      }
    });
    if (!Number.isSafeInteger(Math.round(p.minWageGross * p.sgkCeilingMultiplier))) {
      ctx.addIssue({ code: 'custom', path: ['sgkCeilingMultiplier'], message: 'Tavan hesaplanabilir aralığın dışında' });
    }
  });
