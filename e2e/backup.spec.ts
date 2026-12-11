// Yedekleme (/yonetim/yedekleme): yönetici tam yedeği indirir; veri bozulur; aynı dosyayı seçince içerik ve karşılaştırma
// görünür, onayla geri yüklenir; veri ve fotoğraf işareti eski hâline döner, "Geri yükleme öncesi yedek" kartında otomatik
// yedek çıkar ve indirilebilir. Kullanıcı rolü rayda girişi görmez, adreste "yalnız yöneticilere açık" durumunu görür.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, press, seedEach, test } from './support/fixtures.ts';
import { query } from './support/db.ts';

seedEach('small');

test.describe('yönetici', () => {
  test.use({ role: 'admin' });

  test('yedek al → veri bozulur → yedekten geri yükle', async ({ page }, info) => {
    const dir = mkdtempSync(join(tmpdir(), 'e2e-yedek-'));
    try {
      await page.goto('/yonetim/yedekleme');
      await expect(page.getByRole('heading', { level: 1, name: 'Yedekleme' })).toBeVisible();
      const people = (await query<{ n: number }>('select count(*)::int n from people'))[0]!.n;
      const take = page.locator('section', { has: page.getByRole('heading', { name: 'Yedek al' }) });
      await expect(take.getByRole('row', { name: /^Kişi/ }).getByRole('cell')).toHaveText(String(people));
      // Otomatik yedek kartı ya "henüz yok" ya da önceki koşunun tarihini gösterir (depo projeler arasında ortak).
      await expect(page.getByText(/^(Henüz geri yükleme yapılmadı; otomatik yedek yok\.|Son otomatik yedek: .+)$/)).toBeVisible();

      const [dl] = await Promise.all([page.waitForEvent('download'), press(page, info, take.getByRole('button', { name: 'Yedeği indir' }))]);
      expect(dl.suggestedFilename()).toMatch(/^org-sema-yedek-\d{8}-\d{4}\.osyedek$/);
      const file = join(dir, dl.suggestedFilename());
      await dl.saveAs(file);
      expect(readFileSync(file).subarray(0, 14).toString('latin1')).toBe('ORGSEMA-YEDEK\n');

      // Bozulma: hastane adları ve bir kişinin unvanı değişir.
      const before = await query<{ id: string; name: string }>('select id, name from hospitals order by id');
      const p = (await query<{ id: string; title: string | null }>('select id, title from people order by id limit 1'))[0]!;
      await query(`update hospitals set name = name || ' (bozuk)'`);
      await query(`update people set title = 'Bozuk unvan' where id = $1`, [p.id]);

      const restore = page.locator('section', { has: page.getByRole('heading', { name: 'Yedekten geri yükle' }) });
      await page.getByTestId('backup-file').setInputFiles(file);
      await expect(restore.getByText(/^Yedeğin alındığı an: /)).toBeVisible();
      await expect(restore.getByRole('columnheader', { name: 'Yedekte' })).toBeVisible();
      await expect(restore.getByRole('row', { name: /^Kişi/ }).getByRole('cell').nth(1)).toHaveText(String(people));

      await press(page, info, restore.getByRole('button', { name: 'Geri yükle', exact: true }));
      const dialog = page.getByRole('dialog', { name: 'Yedek geri yüklensin mi?' });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText(/otomatik alınır/)).toBeVisible();
      await press(page, info, dialog.getByRole('button', { name: 'Geri yükle', exact: true }));
      await expect(dialog).toBeHidden();
      await expect(restore.getByText(new RegExp(`${people} kişi ve \\d+ fotoğraf geri geldi`))).toBeVisible();

      expect(await query<{ id: string; name: string }>('select id, name from hospitals order by id')).toEqual(before);
      expect((await query<{ title: string | null }>('select title from people where id = $1', [p.id]))[0]!.title).toBe(p.title);

      // Otomatik yedek kartı: tarih ve indirme.
      await expect(page.getByText(/^Son otomatik yedek: /)).toBeVisible();
      const [pre] = await Promise.all([page.waitForEvent('download'), press(page, info, page.getByRole('button', { name: 'Otomatik yedeği indir' }))]);
      expect(pre.suggestedFilename()).toMatch(/^org-sema-geri-yukleme-oncesi-\d{8}-\d{4}\.osyedek$/);

      // Bozuk dosya: anlaşılır hata, hiçbir şey değişmez.
      await page.getByTestId('backup-file').setInputFiles({ name: 'bozuk.osyedek', mimeType: 'application/octet-stream', buffer: Buffer.from('bozuk') });
      await expect(restore.getByRole('alert')).toContainText('geçerli bir yedek değil');
      await expect(restore.getByRole('button', { name: 'Geri yükle', exact: true })).toHaveCount(0);

      // Yatay taşma yok (telefon dahil).
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test.describe('kullanıcı', () => {
  test.use({ role: 'user' });

  test('rayda Yedekleme yok; adreste yalnız yöneticilere açık', async ({ page }) => {
    await page.goto('/yonetim/parametreler');
    await expect(page.getByRole('link', { name: 'Yedekleme' })).toHaveCount(0);
    await page.goto('/yonetim/yedekleme');
    await expect(page.getByText('Bu ekran yalnız yöneticilere açık')).toBeVisible();
  });
});
