// /yonetim/kullanicilar (yalnız yönetici; App.tsx korur): kullanıcı listesi, ekleme (e-posta, ad, rol), rol değiştirme,
// pasifleştirme/etkinleştirme, departman yetkisi (tüm / seçili departmanlar; yalnız kullanıcı rolünde uygulanır).
// Yöneticilik kaldırma ve pasifleştirme onay ister; sunucunun 409 "son yönetici" yanıtı
// onay kutusunda Türkçe açıklanır. Her hata Türkçe (describeError → tr.ts err.*); ham kod gösterilmez.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useMemo, useState, type FormEvent } from 'react';
import { ApiError, api, describeError } from '../../api.ts';
import { EmailText, Empty, Select, Skeleton, SortHeader, TableWrap } from '../../components/Data.tsx';
import { Dialog } from '../../components/Dialog.tsx';
import { Icon } from '../../components/Icon.tsx';
import { MenuButton, type MenuItem } from '../../components/Menu.tsx';
import { BarActions, BarScope } from '../../components/Shell.tsx';
import type { SortState } from '../../components/sort.ts';
import { useToast } from '../../components/Toast.tsx';
import { auditTime } from '../../admin/auditModel.ts';
import { DeptScopeField } from '../../admin/DeptScopeField.tsx';
import { deptLabel, fromDepartments, toDepartments, type Departments, type DeptOption } from '../../admin/deptScopeModel.ts';
import { useLiveOrg } from '../../scenario/data.ts';
import { t } from '../../i18n/tr.ts';
import { ME_KEY, useSession, type Role } from '../../session.tsx';

export interface UserRow {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  active: boolean;
  pending: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  /** Departman yetkisi (yalnız kullanıcı rolünde uygulanır). Sunucu her zaman gönderir; yoksa tüm departmanlar sayılır. */
  departments?: Departments;
}

export const USERS_KEY = ['users'] as const;
const collator = new Intl.Collator('tr');
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Status = 'active' | 'pending' | 'inactive';
// "Bekliyor": Entra kimliği bağlanmamış ve hiç girmemiş (yerel geliştirme girişi kimlik bağlamaz; girmişse etkin sayılır)
const statusOf = (u: UserRow): Status => (!u.active ? 'inactive' : u.pending && !u.lastLoginAt ? 'pending' : 'active');
const STATUS_ORDER: Record<Status, number> = { active: 0, pending: 1, inactive: 2 };
const nameOf = (u: UserRow) => u.displayName.trim() || u.email;

type Confirm = { kind: 'demote' | 'deactivate'; user: UserRow };

export function UsersPage() {
  const { user: me } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const users = useQuery({ queryKey: USERS_KEY, queryFn: () => api.get<UserRow[]>('/api/users') });
  // Departman adları canlı yapıdan (yönetici her zaman tüm departmanları görür).
  const org = useLiveOrg();
  const deptOptions: DeptOption[] = useMemo(() => (org.data?.departments ?? []).map((d) => ({ id: d.id, name: d.name })), [org.data]);
  const [editingDeps, setEditingDeps] = useState<UserRow | null>(null);
  const [sort, setSort] = useState<SortState | null>({ key: 'name', dir: 'asc' });
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  // 409 son yönetici sunucunun hata koduyla tanınır (çevrilmiş metinle değil)
  const [confirmErr, setConfirmErr] = useState<{ text: string; lastAdmin: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const items = users.data ?? [];
  const admins = items.filter((u) => u.role === 'admin' && u.active).length;
  const rows = useMemo(() => {
    const r = [...items];
    if (!sort) return r;
    const k = sort.dir === 'asc' ? 1 : -1;
    return r.sort((a, b) => {
      switch (sort.key) {
        case 'email': return collator.compare(a.email, b.email) * k;
        case 'role': return (a.role === b.role ? 0 : a.role === 'admin' ? -1 : 1) * k;
        case 'status': return (STATUS_ORDER[statusOf(a)] - STATUS_ORDER[statusOf(b)]) * k;
        case 'lastLogin': return ((a.lastLoginAt ?? '').localeCompare(b.lastLoginAt ?? '')) * k;
        default: return collator.compare(nameOf(a), nameOf(b)) * k;
      }
    });
  }, [items, sort]);

  /** PATCH; başarıda liste (ve kendi rolü değiştiyse oturum) yenilenir. Hata çağırana döner. */
  const patch = async (u: UserRow, body: { role?: Role; active?: boolean; departments?: Departments }) => {
    const after = await api.send<UserRow>('PATCH', `/api/users/${encodeURIComponent(u.id)}`, body);
    qc.setQueryData<UserRow[]>(USERS_KEY, (old) => old?.map((x) => (x.id === after.id ? after : x)));
    void qc.invalidateQueries({ queryKey: USERS_KEY });
    const name = nameOf(after);
    if (body.departments !== undefined) toast.show(t('users.updated.deps', { name }), 'success');
    else if (body.role) toast.show(t(body.role === 'admin' ? 'users.updated.admin' : 'users.updated.user', { name }), 'success');
    else toast.show(t(after.active ? 'users.updated.active' : 'users.updated.inactive', { name }), 'success');
    if (u.id === me?.id) void qc.invalidateQueries({ queryKey: ME_KEY });
  };

  const direct = async (u: UserRow, body: { role?: Role; active?: boolean }) => {
    try {
      await patch(u, body);
    } catch (e) {
      toast.show(describeError(e), 'error');
    }
  };

  const runConfirm = async () => {
    if (!confirm) return;
    setBusy(true);
    setConfirmErr(null);
    try {
      await patch(confirm.user, confirm.kind === 'demote' ? { role: 'user' } : { active: false });
      setConfirm(null);
    } catch (e) {
      setConfirmErr({ text: describeError(e), lastAdmin: e instanceof ApiError && e.code === 'lastAdmin' });
    } finally {
      setBusy(false);
    }
  };

  const openConfirm = (c: Confirm) => {
    setConfirmErr(null);
    setConfirm(c);
  };

  const menuFor = (u: UserRow): MenuItem[] => [
    u.role === 'admin'
      ? { key: 'role', label: t('users.makeUser'), icon: 'users', onSelect: () => openConfirm({ kind: 'demote', user: u }) }
      : { key: 'role', label: t('users.makeAdmin'), icon: 'users', onSelect: () => { void direct(u, { role: 'admin' }); } },
    u.active
      ? { key: 'active', label: t('users.deactivate'), icon: 'close', onSelect: () => openConfirm({ kind: 'deactivate', user: u }) }
      : { key: 'active', label: t('users.activate'), icon: 'check', onSelect: () => { void direct(u, { active: true }); } },
    // Departman yetkisi yalnız kullanıcı rolünde uygulanır (yönetici her zaman tümünü görür).
    ...(u.role === 'user' ? [{ key: 'deps', label: t('users.editDeps'), icon: 'filter' as const, onSelect: () => setEditingDeps(u) }] : []),
  ];

  const self = confirm?.user.id === me?.id;
  const lastAdmin = confirmErr?.lastAdmin === true;

  return (
    <div className="page page--admin">
      <header className="page-head admin-head">
        <h1 className="page-title">{t('page.kullanicilar')}</h1>
      </header>
      <p className="page-lead admin-lead">{t('users.lead')}</p>
      {users.data && <BarScope>{t('users.scope', { n: items.length, admins })}</BarScope>}
      <BarActions>
        <button type="button" className="button button--primary button--sm" onClick={() => setAdding(true)}>
          <Icon name="plus" size={16} />{t('users.add')}
        </button>
      </BarActions>

      {users.error ? (
        <div className="admin-state">
          <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{describeError(users.error)}</p></div>
          <button type="button" className="button button--secondary" onClick={() => { void users.refetch(); }}>{t('action.retry')}</button>
        </div>
      ) : users.isPending ? (
        <Skeleton rows={4} />
      ) : items.length === 0 ? (
        <Empty title={t('users.emptyTitle')} />
      ) : (
        <TableWrap label={t('users.tableLabel')} stickyEnd>
          <UsersTable rows={rows} sort={sort} onSort={setSort} meId={me?.id} menuFor={menuFor} deptOptions={deptOptions} />
        </TableWrap>
      )}

      <DeptDialog
        user={editingDeps}
        options={deptOptions}
        onClose={() => setEditingDeps(null)}
        onSave={async (deps) => { await patch(editingDeps!, { departments: deps }); setEditingDeps(null); }}
      />

      <AddUserDialog
        open={adding}
        deptOptions={deptOptions}
        onClose={() => setAdding(false)}
        onAdded={(u) => {
          qc.setQueryData<UserRow[]>(USERS_KEY, (old) => (old ? [...old, u] : old));
          void qc.invalidateQueries({ queryKey: USERS_KEY });
          toast.show(t('users.added', { email: u.email }), 'success');
          setAdding(false);
        }}
      />

      <Dialog
        open={confirm !== null}
        onClose={() => { if (!busy) setConfirm(null); }}
        size="sm"
        title={confirm?.kind === 'demote' ? t('users.demoteTitle') : t('users.deactivateTitle')}
        actions={(
          <>
            <button type="button" className="button button--ghost" onClick={() => setConfirm(null)} disabled={busy}>{t('action.cancel')}</button>
            <button type="button" className="button button--secondary" onClick={() => { void runConfirm(); }} disabled={busy || lastAdmin}>
              {busy ? t('users.saving') : confirm?.kind === 'demote' ? t('users.demoteConfirm') : t('users.deactivateConfirm')}
            </button>
          </>
        )}
      >
        {confirm && (
          <div className="confirm-body">
            <p>{t(confirm.kind === 'demote' ? 'users.demoteBody' : 'users.deactivateBody', { name: nameOf(confirm.user) })}</p>
            {self && (
              <div className="notice notice--warning" role="note">
                <Icon name="alert" className="notice__icon" />
                <p>{t(confirm.kind === 'demote' ? 'users.demoteSelf' : 'users.deactivateSelf')}</p>
              </div>
            )}
            {confirmErr && (
              <div className="notice notice--danger" role="alert">
                <Icon name="alert" className="notice__icon" />
                <div>
                  {lastAdmin && <p className="notice__title">{t('users.lastAdminTitle')}</p>}
                  <p>{confirmErr.text}</p>
                </div>
              </div>
            )}
          </div>
        )}
      </Dialog>
    </div>
  );
}

function AddUserDialog({ open, onClose, onAdded, deptOptions }: { open: boolean; onClose: () => void; onAdded: (u: UserRow) => void; deptOptions: readonly DeptOption[] }) {
  const id = useId();
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<Role>('user');
  const [depMode, setDepMode] = useState<'all' | 'some'>('all');
  const [depSel, setDepSel] = useState<string[]>([]);
  const [tried, setTried] = useState(false);
  const [emailErr, setEmailErr] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setEmail(''); setName(''); setRole('user'); setDepMode('all'); setDepSel([]); setTried(false); setEmailErr(null); setErr(null);
    }
  }
  const invalid = !EMAIL.test(email.trim());
  const shownEmailErr = emailErr ?? (tried && invalid ? t('users.err.email') : null);
  // Yönetici için kapsam uygulanmaz: her zaman tüm departmanlar gönderilir.
  const departments = role === 'admin' ? 'all' : toDepartments(depMode, depSel);
  const depErr = tried && departments === null ? t('users.deps.pickOne') : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    setEmailErr(null);
    setErr(null);
    if (invalid) {
      document.getElementById(`${id}-email`)?.focus();
      return;
    }
    if (departments === null) return;
    setBusy(true);
    try {
      const u = await api.send<UserRow>('POST', '/api/users', { email: email.trim(), displayName: name.trim(), role, departments });
      onAdded(u);
    } catch (x) {
      if (x instanceof ApiError && x.code === 'duplicateEmail') {
        setEmailErr(describeError(x));
        document.getElementById(`${id}-email`)?.focus();
      } else if (x instanceof ApiError && x.code === 'validation') setEmailErr(t('users.err.email'));
      else setErr(describeError(x));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => { if (!busy) onClose(); }}
      title={t('users.add')}
      actions={(
        <>
          <button type="button" className="button button--ghost" onClick={onClose} disabled={busy}>{t('action.cancel')}</button>
          <button type="submit" form={`${id}-form`} className="button button--primary" disabled={busy}>
            {busy ? t('users.form.saving') : t('users.form.submit')}
          </button>
        </>
      )}
    >
      <form id={`${id}-form`} className="form" noValidate onSubmit={(e) => { void submit(e); }}>
        <div className="field">
          <label htmlFor={`${id}-email`} className="field__label">{t('users.form.email')}</label>
          <input
            id={`${id}-email`}
            className="input"
            type="email"
            inputMode="email"
            autoComplete="off"
            spellCheck={false}
            maxLength={320}
            value={email}
            aria-invalid={shownEmailErr ? true : undefined}
            aria-describedby={`${id}-email-hint${shownEmailErr ? ` ${id}-email-err` : ''}`}
            onChange={(e) => { setEmail(e.target.value); setEmailErr(null); }}
          />
          <p id={`${id}-email-hint`} className="field-hint">{t('users.form.emailHint')}</p>
          {shownEmailErr && <p id={`${id}-email-err`} className="field-error" role="alert">{shownEmailErr}</p>}
        </div>
        <div className="field">
          <label htmlFor={`${id}-name`} className="field__label">{t('users.form.name')}</label>
          <input id={`${id}-name`} className="input" autoComplete="off" maxLength={200} value={name} aria-describedby={`${id}-name-hint`} onChange={(e) => setName(e.target.value)} />
          <p id={`${id}-name-hint`} className="field-hint">{t('users.form.nameHint')}</p>
        </div>
        <div className="field">
          <label htmlFor={`${id}-role`} className="field__label">{t('users.form.role')}</label>
          <Select id={`${id}-role`} value={role} aria-describedby={`${id}-role-hint`} onChange={(e) => setRole(e.target.value as Role)}>
            <option value="user">{t('session.role.user')}</option>
            <option value="admin">{t('session.role.admin')}</option>
          </Select>
          <p id={`${id}-role-hint`} className="field-hint">{t(role === 'admin' ? 'users.role.adminNote' : 'users.role.userNote')}</p>
        </div>
        {role === 'user' && (
          <DeptScopeField id={`${id}-deps`} mode={depMode} selected={depSel} options={deptOptions} onMode={setDepMode} onSelected={setDepSel} error={depErr} />
        )}
        {err && (
          <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{err}</p></div>
        )}
      </form>
    </Dialog>
  );
}

/**
 * Kullanıcı tablosu. Açık ARIA rolleri (table/rowgroup/row/columnheader/rowheader/cell): telefonda satırlar yığılırken
 * (CSS display) tarayıcı tablo anlamını düşürse de ekran okuyucu tabloyu, başlıkları ve sıralamayı (aria-sort) duyar.
 */
export function UsersTable({ rows, sort, onSort, meId, menuFor, deptOptions = [] }: {
  rows: readonly UserRow[]; sort: SortState | null; onSort: (s: SortState) => void; meId: string | undefined; menuFor: (u: UserRow) => MenuItem[];
  deptOptions?: readonly DeptOption[];
}) {
  return (
    <table className="table users-table" role="table" aria-label={t('users.tableLabel')}>
      <thead role="rowgroup">
        <tr role="row">
          <SortHeader label={t('users.col.name')} sortKey="name" sort={sort} onSort={onSort} />
          <SortHeader label={t('users.col.email')} sortKey="email" sort={sort} onSort={onSort} />
          <SortHeader label={t('users.col.role')} sortKey="role" sort={sort} onSort={onSort} />
          <th scope="col" role="columnheader" className="users-table__deps-head">{t('users.col.departments')}</th>
          <SortHeader label={t('users.col.status')} sortKey="status" sort={sort} onSort={onSort} />
          <SortHeader label={t('users.col.lastLogin')} sortKey="lastLogin" sort={sort} onSort={onSort} first="desc" />
          <th scope="col" role="columnheader"><span className="sr-only">{t('users.col.actions')}</span></th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        {rows.map((u) => {
          const st = statusOf(u);
          return (
            <tr key={u.id} role="row" className={u.active ? undefined : 'is-inactive'}>
              <th scope="row" role="rowheader">
                <span className="users-table__name">
                  {u.displayName.trim() ? u.displayName : <span className="muted">{t('users.noName')}</span>}
                  {u.id === meId && <span className="you-tag">{t('users.you')}</span>}
                </span>
              </th>
              <td role="cell" className="users-table__email"><EmailText email={u.email} /></td>
              <td role="cell" className="users-table__role">{u.role === 'admin' ? t('session.role.admin') : t('session.role.user')}</td>
              <td role="cell" className="users-table__deps">
                <span className="users-table__deps-label">{t('users.col.departments')}: </span>
                {deptLabel(u.role, u.departments ?? 'all', deptOptions)}
              </td>
              <td role="cell" className="users-table__status">
                <span className={`user-status user-status--${st}`} title={st === 'pending' ? t('users.pendingHint') : undefined}>
                  {t(`users.status.${st}`)}
                </span>
              </td>
              <td role="cell" className="users-table__when">
                {/* telefonda satır yığılır: sütun başlığı görünmediği için değerin adı yanında */}
                <span className="users-table__when-label">{t('users.col.lastLogin')}: </span>
                {u.lastLoginAt ? auditTime(u.lastLoginAt) : <span className="muted">{t('users.never')}</span>}
              </td>
              <td role="cell" className="users-table__actions">
                <MenuButton variant="icon" icon="more" float label={t('users.actionsFor', { name: nameOf(u) })} items={menuFor(u)} />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Departman yetkisi düzenleme: tüm departmanlar ya da seçili departmanlar (tek ya da birden çok). */
function DeptDialog({ user, options, onClose, onSave }: {
  user: UserRow | null; options: readonly DeptOption[]; onClose: () => void; onSave: (d: Departments) => Promise<void>;
}) {
  const id = useId();
  const [mode, setMode] = useState<'all' | 'some'>('all');
  const [selected, setSelected] = useState<string[]>([]);
  const [tried, setTried] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [forId, setForId] = useState<string | null>(null);
  if ((user?.id ?? null) !== forId) {
    setForId(user?.id ?? null);
    if (user) {
      const s = fromDepartments(user.departments ?? 'all', options);
      setMode(s.mode); setSelected(s.selected); setTried(false); setErr(null);
    }
  }
  const value = toDepartments(mode, selected);
  const pickErr = tried && value === null ? t('users.deps.pickOne') : null;
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    setErr(null);
    if (value === null) return;
    setBusy(true);
    try {
      await onSave(value);
    } catch (x) {
      setErr(describeError(x));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={user !== null}
      onClose={() => { if (!busy) onClose(); }}
      title={user ? t('users.depsTitle', { name: nameOf(user) }) : ''}
      actions={(
        <>
          <button type="button" className="button button--ghost" onClick={onClose} disabled={busy}>{t('action.cancel')}</button>
          <button type="submit" form={`${id}-form`} className="button button--primary" disabled={busy}>{busy ? t('users.saving') : t('users.depsSave')}</button>
        </>
      )}
    >
      <form id={`${id}-form`} className="form" noValidate onSubmit={(e) => { void save(e); }}>
        <DeptScopeField id={`${id}-deps`} mode={mode} selected={selected} options={options} onMode={setMode} onSelected={setSelected} error={pickErr} />
        {err && <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{err}</p></div>}
      </form>
    </Dialog>
  );
}
