// İlk yönetici (ve sonradan kurtarma): pnpm admin:add <e-posta> [ad]
// POST /api/users ile aynı kaydı açar: Entra kimliği bağlanmamış (bekleyen) yönetici; kişi ilk Microsoft girişinde
// e-posta + kiracıyla bağlanır. İkinci çağrı yinelenmez. Kayıtlı ama yönetici olmayan ya da pasif hesap yöneticiye
// çevrilip etkinleştirilir. Her yazma aynı transaction'da denetlenir; aktör yoktur (sistem), ayrıntıda source: 'cli'.
// Çıktı Türkçe; e-posta dışında kişisel veri yazdırılmaz.
import { z } from 'zod';
import { audit } from '../audit.ts';
import { loadConfig } from '../config.ts';
import { createDb, withTx, type Db } from '../db.ts';
import { getUser, insertPendingUser, updateUser } from '../repo/users.ts';

export type AddAdminStatus = 'created' | 'exists' | 'promoted';

/** Kullanıcının düzeltebileceği giriş hatası (ileti olduğu gibi yazdırılır). */
export class AddAdminInputError extends Error {}

const emailSchema = z.string().trim().max(320).pipe(z.email());
const nameSchema = z.string().trim().max(200);

export async function addAdmin(db: Db, o: { email: string; displayName: string; tid: string }): Promise<{ status: AddAdminStatus; id: string }> {
  const parsed = emailSchema.safeParse(o.email);
  if (!parsed.success) throw new AddAdminInputError('Geçerli bir e-posta adresi yazın.');
  const email = parsed.data;
  const name = nameSchema.safeParse(o.displayName);
  if (!name.success) throw new AddAdminInputError('Ad soyad en çok 200 karakter olabilir.');
  const displayName = name.data;
  try {
    return await withTx(db, async (c) => {
      const found = (await c.query<{ id: string }>('select id from users where lower(email) = lower($1) for update', [email])).rows[0];
      if (!found) {
        const u = await insertPendingUser(c, { email, displayName, role: 'admin', active: true, tid: o.tid });
        await audit(c, { actorId: null, action: 'user.create', resourceType: 'user', resourceId: u.id, detail: { email, role: 'admin', active: true, source: 'cli' } });
        return { status: 'created' as const, id: u.id };
      }
      const before = (await getUser(c, found.id))!;
      if (before.role === 'admin' && before.active) return { status: 'exists' as const, id: before.id };
      const after = await updateUser(c, before.id, { role: 'admin', active: true });
      const changed = (['role', 'active'] as const).filter((k) => before[k] !== after[k]);
      await audit(c, {
        actorId: null, action: 'user.update', resourceType: 'user', resourceId: before.id,
        detail: { email: before.email, source: 'cli', before: Object.fromEntries(changed.map((k) => [k, before[k]])), after: Object.fromEntries(changed.map((k) => [k, after[k]])) },
      });
      return { status: 'promoted' as const, id: before.id };
    });
  } catch (e) {
    // Eşzamanlı ikinci çağrı (benzersiz e-posta dizini): kayıt öbür çağrıda açıldı.
    if ((e as { code?: unknown }).code === '23505') {
      const id = (await db.query<{ id: string }>('select id from users where lower(email) = lower($1)', [email])).rows[0]!.id;
      return { status: 'exists', id };
    }
    throw e;
  }
}

const MESSAGE: Record<AddAdminStatus, string> = {
  created: 'Bekleyen yönetici kaydı açıldı: {email}. Kişi ilk Microsoft girişinde bu kayda bağlanır.',
  exists: '{email} zaten etkin bir yönetici; değişiklik yapılmadı.',
  promoted: '{email} yönetici yapıldı ve etkinleştirildi.',
};

interface CliIo { log(s: string): void; error(s: string): void }

/** Komut satırı: çıkış kodu döner (0 başarı, 1 hata, 2 kullanım). Bağlantı ayrıntısı (adres, parola) yazdırılmaz. */
export async function runAddAdminCli(argv: string[], env: NodeJS.ProcessEnv, io: CliIo = console): Promise<number> {
  const [email, ...rest] = argv;
  if (!email) {
    io.error('Kullanım: pnpm admin:add <e-posta> [ad soyad]');
    return 2;
  }
  let config: ReturnType<typeof loadConfig>;
  try {
    config = loadConfig(env);
  } catch (e) {
    // Yapılandırma iletileri değer içermez (yalnız değişken adı ve kural).
    io.error(`Yönetici eklenemedi: yapılandırma geçersiz (${e instanceof Error ? e.message : 'bilinmeyen hata'}).`);
    return 1;
  }
  const db = createDb(config.databaseUrl, 2);
  try {
    // Entra yapılandırılmamışsa (yerel geliştirme) kiracı 'dev': POST /api/users ile aynı kural.
    const r = await addAdmin(db, { email, displayName: rest.join(' '), tid: config.entra?.tenantId ?? 'dev' });
    io.log(MESSAGE[r.status].replace('{email}', email.trim()));
    return 0;
  } catch (e) {
    io.error(e instanceof AddAdminInputError ? e.message : 'Yönetici eklenemedi: veritabanına bağlanılamadı ya da kayıt yazılamadı.');
    return 1;
  } finally {
    await db.end();
  }
}

if (import.meta.main) {
  process.exitCode = await runAddAdminCli(process.argv.slice(2), process.env);
}
