-- Chạy toàn bộ script này trong Supabase > SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  role text not null default 'user' check (role in ('master','user')),
  created_at timestamptz not null default now()
);

create table if not exists public.devices (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  category text not null check (category in ('Điện','IT','Hệ thống lạnh','Khu bay')),
  location text not null default '',
  description text not null default '',
  status text not null default 'Bình thường' check (status in ('Bình thường','Hư hỏng','Bảo trì')),
  fault_since timestamptz,
  manager text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.device_events (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.devices(id) on delete cascade,
  status text not null check (status in ('Bình thường','Hư hỏng','Bảo trì')),
  note text not null,
  actor_name text not null,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.devices enable row level security;
alter table public.device_events enable row level security;

-- Người đã đăng nhập xem được hồ sơ của mình; Master được quản lý hồ sơ.
create policy "profile read self or master" on public.profiles for select to authenticated
using (id = auth.uid() or exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='master'));
create policy "master insert profiles" on public.profiles for insert to authenticated
with check (exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='master'));
create policy "master update profiles" on public.profiles for update to authenticated
using (exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='master'))
with check (exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='master'));

create policy "authenticated read devices" on public.devices for select to authenticated using (true);
create policy "master insert devices" on public.devices for insert to authenticated
with check (exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='master'));
create policy "master update devices" on public.devices for update to authenticated
using (exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='master'))
with check (exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='master'));
create policy "master delete devices" on public.devices for delete to authenticated
using (exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='master'));

create policy "authenticated read events" on public.device_events for select to authenticated using (true);
create policy "authenticated insert events" on public.device_events for insert to authenticated with check (true);

-- User được phép cập nhật tình trạng và nhân viên quản lý, nhưng không sửa mã/tên/danh mục/mô tả.
create policy "user update operational fields" on public.devices for update to authenticated
using (exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='user'))
with check (exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='user'));

-- Ghi chú: để giới hạn chính xác các cột user được sửa, production nên chuyển cập nhật trạng thái
-- sang PostgreSQL function/RPC có kiểm tra quyền, thay vì cấp quyền UPDATE toàn dòng.
