import { revalidatePath } from 'next/cache';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { recordActivity } from '@/lib/activity';
import { recordAssignmentResultsSafely } from '@/lib/assignment-history';
import { canAccessModule, getRoleLabel, getSession } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import FormSubmitButton from '@/components/form-submit-button';
import PasswordToggle from '@/components/password-toggle';
import AvatarPicker from '@/components/avatar-picker';
import { Icon } from '@/components/icons';
import UserCreateDialog from '@/components/user-create-dialog';
import UserEditDialog from '@/components/user-edit-dialog';

const ROLE_OPTIONS = [
  { value: 'CEO', label: 'CEO' },
  { value: 'MANAGER', label: 'Quản lý' },
  { value: 'SALE', label: 'Sale' },
  { value: 'CHIEF_ACCOUNTANT', label: 'Kế toán trưởng' },
  { value: 'ACCOUNTANT', label: 'Kế toán viên' },
] as const;

type RoleValue = (typeof ROLE_OPTIONS)[number]['value'];
const isRoleValue = (value: string): value is RoleValue => ROLE_OPTIONS.some((option) => option.value === value);

const CATEGORY_OPTIONS = ['Chưa phân loại', 'Thời trang Quận 4', 'Kho vải Quận 4', 'Kho vải Bến Thành', 'Tổng điều hành'];

async function getUsers() {
  try {
    const users = await prisma.user.findMany({
      orderBy: { createdAt: 'desc' },
      include: { organization: true },
    });

    return users.map((user) => ({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      category: user.category,
      password: user.password,
      avatar: user.avatar,
      org: user.organization.name,
      createdAt: new Intl.DateTimeFormat('vi-VN', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      }).format(user.createdAt),
    }));
  } catch {
    return [];
  }
}

async function updateUserRole(formData: FormData) {
  'use server';

  const session = getSession(await cookies());

  if (!session || (session.role !== 'CEO' && session.role !== 'MANAGER')) {
    return;
  }

  const userId = String(formData.get('userId') ?? '').trim();

  if (!userId) {
    return;
  }

  const targetUser = await prisma.user.findUnique({ where: { id: userId } });
  const roleValue = String(formData.get('role') ?? targetUser?.role ?? 'SALE');
  const role: RoleValue = isRoleValue(roleValue) ? roleValue : 'SALE';
  const categoryValue = String(formData.get('category') ?? targetUser?.category ?? 'Chưa phân loại');
  const category = ['Thời trang Quận 4', 'Kho vải Quận 4', 'Kho vải Bến Thành', 'Tổng điều hành', 'Chưa phân loại'].includes(categoryValue)
    ? categoryValue
    : 'Chưa phân loại';

  await prisma.user.update({
    where: { id: userId },
    data: {
      role,
      category,
    },
  });

  await recordActivity({
    userEmail: session.email,
    action: 'updated_role',
    entityType: 'user',
    entityId: userId,
    details: `${targetUser?.name ?? 'User'} → ${role}`,
  });

  revalidatePath('/admin/users');
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function editUser(formData: FormData): Promise<{ error?: string }> {
  'use server';

  const session = getSession(await cookies());

  if (!session || (session.role !== 'CEO' && session.role !== 'MANAGER')) {
    return { error: 'Bạn không có quyền sửa người dùng.' };
  }

  const userId = String(formData.get('userId') ?? '').trim();
  const targetUser = userId ? await prisma.user.findUnique({ where: { id: userId } }) : null;

  if (!targetUser) {
    return { error: 'Không tìm thấy người dùng này.' };
  }

  const name = String(formData.get('name') ?? '').trim();
  const email = String(formData.get('email') ?? '').trim().toLowerCase();
  const password = String(formData.get('password') ?? '').trim();
  const roleValue = String(formData.get('role') ?? targetUser.role);
  const role: RoleValue = isRoleValue(roleValue) ? roleValue : targetUser.role;
  const categoryValue = String(formData.get('category') ?? targetUser.category);
  const category = CATEGORY_OPTIONS.includes(categoryValue) ? categoryValue : 'Chưa phân loại';

  if (!name) return { error: 'Vui lòng nhập họ tên.' };
  if (!EMAIL_PATTERN.test(email)) return { error: 'Email không hợp lệ.' };

  if (email !== targetUser.email.toLowerCase()) {
    const taken = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (taken) return { error: 'Email này đã được dùng cho tài khoản khác.' };
  }

  await prisma.user.update({
    where: { id: userId },
    data: { name, email, role, category, ...(password ? { password } : {}) },
  });

  const changes = [
    name !== targetUser.name ? `tên → ${name}` : '',
    email !== targetUser.email.toLowerCase() ? `email → ${email}` : '',
    role !== targetUser.role ? `vai trò → ${role}` : '',
    category !== targetUser.category ? `phân loại → ${category}` : '',
    password ? 'đổi mật khẩu' : '',
  ].filter(Boolean);

  await recordActivity({
    userEmail: session.email,
    action: 'updated_user',
    entityType: 'user',
    entityId: userId,
    details: `${targetUser.name} (${targetUser.email}): ${changes.join(', ') || 'không đổi'}`,
  });

  revalidatePath('/admin/users');
  return {};
}

async function createUser(formData: FormData) {
  'use server';

  const session = getSession(await cookies());

  if (!session || (session.role !== 'CEO' && session.role !== 'MANAGER')) {
    return;
  }

  const name = String(formData.get('name') ?? '').trim();
  const email = String(formData.get('email') ?? '').trim();
  const password = String(formData.get('password') ?? '').trim();
  const rawRole = String(formData.get('role') ?? 'SALE');
  const rawCategory = String(formData.get('category') ?? 'Chưa phân loại');
  const role: RoleValue = isRoleValue(rawRole) ? rawRole : 'SALE';
  const category = ['Thời trang Quận 4', 'Kho vải Quận 4', 'Kho vải Bến Thành', 'Tổng điều hành', 'Chưa phân loại'].includes(rawCategory)
    ? rawCategory
    : 'Chưa phân loại';

  if (!name || !email || !password) {
    return;
  }

  const org = await prisma.organization.findFirst({ where: { slug: 'gusa' } });

  if (!org) {
    return;
  }

  const created = await prisma.user.upsert({
    where: { email },
    update: { name, role, category, password },
    create: {
      email,
      name,
      password,
      role,
      category,
      orgId: org.id,
    },
  });

  await recordActivity({
    userEmail: session.email,
    action: 'created_user',
    entityType: 'user',
    entityId: created.id,
    details: `${name} (${email}) assigned ${role}`,
  });

  revalidatePath('/admin/users');
}

// Data URLs from AvatarPicker are ~10KB; the cap only stops oversized or foreign payloads.
const AVATAR_MAX_LENGTH = 200_000;

async function updateAvatar(formData: FormData) {
  'use server';

  const session = getSession(await cookies());

  if (!session || (session.role !== 'CEO' && session.role !== 'MANAGER')) {
    return;
  }

  const userId = String(formData.get('userId') ?? '').trim();
  const avatar = String(formData.get('avatar') ?? '');

  if (!userId || avatar.length > AVATAR_MAX_LENGTH || (avatar && !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(avatar))) {
    return;
  }

  await prisma.user.update({ where: { id: userId }, data: { avatar: avatar || null } });
  revalidatePath('/admin/users');
}

async function deleteUser(formData: FormData) {
  'use server';

  const session = getSession(await cookies());

  if (!session || (session.role !== 'CEO' && session.role !== 'MANAGER')) {
    return;
  }

  const userId = String(formData.get('userId') ?? '').trim();

  if (!userId) {
    return;
  }

  const targetUser = await prisma.user.findUnique({ where: { id: userId } });

  if (!targetUser) {
    return;
  }

  if (targetUser.email.toLowerCase() === session.email.toLowerCase()) {
    return;
  }

  // Their customer assignments are deleted with them; keep each period's result first.
  await recordAssignmentResultsSafely({ saleId: userId }, 'removed');

  const actor = await prisma.user.findUnique({ where: { email: session.email.toLowerCase() }, select: { id: true } });

  // Foreign keys block deleting a user who still owns records, so detach or hand them over first.
  // Revenue reports keep the salesperson's name and email; plans and customers they handed out move to whoever deletes them.
  await prisma.$transaction([
    prisma.salesReport.updateMany({ where: { salespersonId: userId }, data: { salespersonId: null } }),
    prisma.activityLog.updateMany({ where: { userId }, data: { userId: null } }),
    prisma.salesAssignment.deleteMany({ where: { assigneeId: userId } }),
    ...(actor
      ? [
          prisma.salesAssignment.updateMany({ where: { managerId: userId }, data: { managerId: actor.id } }),
          prisma.customerAssignment.updateMany({ where: { assignedById: userId, saleId: { not: userId } }, data: { assignedById: actor.id } }),
        ]
      : [prisma.salesAssignment.deleteMany({ where: { managerId: userId } })]),
    prisma.document.deleteMany({ where: { ownerId: userId } }),
    prisma.dashboard.deleteMany({ where: { ownerId: userId } }),
    prisma.user.delete({ where: { id: userId } }),
  ]);

  await recordActivity({
    userEmail: session.email,
    action: 'deleted_user',
    entityType: 'user',
    entityId: userId,
    details: `${targetUser.name} (${targetUser.email}) deleted`,
  });

  revalidatePath('/admin/users');
}

const ROLE_FILTERS = [{ value: '', label: 'Tất cả' }, ...ROLE_OPTIONS] as const;

const fold = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

function filterHref(role: string, q: string) {
  const params = new URLSearchParams();
  if (role) params.set('role', role);
  if (q) params.set('q', q);
  const query = params.toString();
  return query ? `/admin/users?${query}` : '/admin/users';
}

export default async function AdminUsersPage({ searchParams }: { searchParams: Promise<{ q?: string; role?: string }> }) {
  const session = getSession(await cookies());

  if (!session) {
    redirect('/login');
  }

  if (!canAccessModule(session.role, 'admin-users')) {
    redirect('/');
  }

  const params = await searchParams;
  const q = (params.q ?? '').trim().slice(0, 100);
  const roleFilter = ROLE_OPTIONS.some((option) => option.value === params.role) ? params.role ?? '' : '';

  const users = await getUsers();
  const countFor = (role: string) => (role ? users.filter((user) => user.role === role).length : users.length);
  const needle = fold(q);
  const visible = users.filter((user) => (!roleFilter || user.role === roleFilter) && (!needle || fold(`${user.name} ${user.email}`).includes(needle)));

  return (
    <main className="ul-page">
      <header className="ul-head">
        <div>
          <h1>Người dùng</h1>
          <p>Tạo tài khoản, phân quyền và phân loại nhân sự theo kho · Bạn đang đăng nhập với quyền {getRoleLabel(session.role)}</p>
        </div>
        <UserCreateDialog action={createUser} roles={[...ROLE_OPTIONS]} categories={CATEGORY_OPTIONS} />
      </header>

      <section className="ul-card">
        <div className="ul-toolbar">
          <nav className="ul-tabs" aria-label="Lọc theo vai trò">
            {ROLE_FILTERS.map((option) => (
              <Link key={option.value || 'all'} href={filterHref(option.value, q)} className={roleFilter === option.value ? 'is-active' : undefined} aria-current={roleFilter === option.value ? 'page' : undefined}>
                {option.label} <span>{countFor(option.value)}</span>
              </Link>
            ))}
          </nav>
          <form className="ul-search" action="/admin/users" role="search">
            {roleFilter ? <input type="hidden" name="role" value={roleFilter} /> : null}
            <Icon name="search" size={16} />
            <input type="search" name="q" defaultValue={q} placeholder="Tìm theo tên, email" aria-label="Tìm người dùng" autoComplete="off" />
          </form>
        </div>

        {visible.length === 0 ? (
          <div className="ul-empty">{users.length ? 'Không có người dùng nào khớp bộ lọc.' : 'Chưa có người dùng nào. Bấm "Thêm mới" để tạo tài khoản.'}</div>
        ) : (
          <div className="ul-grid-scroll">
            <table className="ul-grid">
              <thead>
                <tr>
                  <th className="ul-col-no">STT</th>
                  <th>Họ và tên</th>
                  <th>Vai trò</th>
                  <th>Phân loại</th>
                  <th>Mật khẩu</th>
                  <th>Ngày tạo</th>
                  <th className="ul-col-actions">Chức năng</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((user, index) => {
                  const isSelf = user.email.toLowerCase() === session.email.toLowerCase();
                  // Role and category sit in their own columns but submit with the form in the last cell.
                  const formId = `user-role-${user.id}`;

                  return (
                    <tr key={user.id}>
                      <td className="ul-col-no">{index + 1}</td>
                      <td>
                        <div className="ul-identity">
                          <AvatarPicker userId={user.id} name={user.name} role={user.role} avatar={user.avatar} action={updateAvatar} />
                          <div>
                            <strong>
                              {user.name}
                              {isSelf ? <span className="ul-self">Bạn</span> : null}
                            </strong>
                            <small>{user.email}</small>
                          </div>
                        </div>
                      </td>
                      <td>
                        {/* Keyed by the saved value: after Lưu, React resets the form to each field's default, so the
                            selects are rebuilt with the new value as default instead of snapping back to the old one. */}
                        <select key={user.role} form={formId} name="role" defaultValue={user.role} aria-label={`Vai trò của ${user.name}`} className={`ul-select ul-role-${user.role.toLowerCase()}`}>
                          {ROLE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                        </select>
                      </td>
                      <td>
                        <select key={user.category || 'Chưa phân loại'} form={formId} name="category" defaultValue={user.category || 'Chưa phân loại'} aria-label={`Phân loại của ${user.name}`} className="ul-select">
                          {CATEGORY_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
                        </select>
                      </td>
                      <td><PasswordToggle password={user.password} userName={user.name} /></td>
                      <td className="ul-date">{user.createdAt}</td>
                      <td className="ul-col-actions">
                        <div className="ul-actions">
                          <UserEditDialog user={user} action={editUser} roles={[...ROLE_OPTIONS]} categories={CATEGORY_OPTIONS} />
                          <form id={formId} action={updateUserRole}>
                            <input type="hidden" name="userId" value={user.id} />
                            <FormSubmitButton className="ul-link" pendingLabel="Đang lưu...">Lưu</FormSubmitButton>
                          </form>
                          <form action={deleteUser}>
                            <input type="hidden" name="userId" value={user.id} />
                            <FormSubmitButton
                              className="ul-icon-btn"
                              pendingLabel="…"
                              disabled={isSelf}
                              aria-label={isSelf ? 'Không thể xóa tài khoản đang đăng nhập' : `Xóa người dùng ${user.name}`}
                            >
                              <Icon name="trash" size={16} />
                            </FormSubmitButton>
                          </form>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <footer className="ul-foot">Tổng số: <strong>{visible.length}</strong> bản ghi{visible.length !== users.length ? ` (trên ${users.length})` : ''}</footer>
      </section>
    </main>
  );
}
