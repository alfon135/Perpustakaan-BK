  create extension if not exists pgcrypto;

  create table if not exists public.admin_users (
    user_id uuid primary key references auth.users(id) on delete cascade,
    created_at timestamptz not null default now()
  );

  create table if not exists public.books (
    id uuid primary key default gen_random_uuid(),
    title text not null,
    author text not null,
    category text not null,
    publisher text not null default '',
    published_year integer,
    isbn text not null default '',
    status text not null default 'Tersedia' check (status in ('Tersedia', 'Dipinjam')),
    cover_url text not null default '',
    created_by uuid references auth.users(id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  );

  create table if not exists public.news (
    id uuid primary key default gen_random_uuid(),
    title text not null,
    summary text not null default '',
    body text not null default '',
    published_at date not null default current_date,
    created_by uuid references auth.users(id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  );

  create table if not exists public.works (
    id uuid primary key default gen_random_uuid(),
    title text not null,
    creator text not null,
    work_type text not null default 'Lainnya',
    class_name text not null default '',
    summary text not null default '',
    created_by uuid references auth.users(id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  );

  create table if not exists public.loan_records (
    id uuid primary key default gen_random_uuid(),
    book_id uuid references public.books(id) on delete set null,
    book_title text not null,
    borrower_name text not null,
    grade text not null,
    major text not null,
    duration_days integer not null check (duration_days in (3, 7, 14)),
    status text not null default 'Aktif' check (status in ('Aktif', 'Selesai')),
    loaned_at timestamptz not null default now(),
    due_at timestamptz not null,
    returned_at timestamptz
  );

  create table if not exists public.library_settings (
    id integer primary key check (id = 1),
    school_name text not null default 'SMK Bhina Karya Karanganyar',
    address text not null default 'SMK Bhina Karya Karanganyar, Karanganyar, Jawa Tengah',
    opening_hours text not null default 'Senin–Jumat · 07.00–15.00 WIB',
    announcement text not null default 'Selamat datang di Sistem Perpustakaan Sekolah.',
    theme text not null default 'light' check (theme in ('light', 'dark')),
    updated_at timestamptz not null default now()
  );

  insert into public.library_settings (id) values (1)
  on conflict (id) do nothing;

  create or replace function public.is_library_admin()
  returns boolean
  language sql
  stable
  security definer
  set search_path = ''
  as $$
    select exists (
      select 1 from public.admin_users where user_id = auth.uid()
    );
  $$;

  revoke all on function public.is_library_admin() from public;
  grant execute on function public.is_library_admin() to authenticated;

  alter table public.admin_users enable row level security;
  alter table public.books enable row level security;
  alter table public.news enable row level security;
  alter table public.works enable row level security;
  alter table public.loan_records enable row level security;
  alter table public.library_settings enable row level security;

  drop policy if exists "Admins can read own admin record" on public.admin_users;
  create policy "Admins can read own admin record" on public.admin_users
    for select to authenticated using (user_id = auth.uid());

  drop policy if exists "Public can read books" on public.books;
  create policy "Public can read books" on public.books
    for select to anon, authenticated using (true);
  drop policy if exists "Admins can manage books" on public.books;
  create policy "Admins can manage books" on public.books
    for all to authenticated using (public.is_library_admin()) with check (public.is_library_admin());

  drop policy if exists "Public can read news" on public.news;
  create policy "Public can read news" on public.news
    for select to anon, authenticated using (true);
  drop policy if exists "Admins can manage news" on public.news;
  create policy "Admins can manage news" on public.news
    for all to authenticated using (public.is_library_admin()) with check (public.is_library_admin());

  drop policy if exists "Public can read works" on public.works;
  create policy "Public can read works" on public.works
    for select to anon, authenticated using (true);
  drop policy if exists "Admins can manage works" on public.works;
  create policy "Admins can manage works" on public.works
    for all to authenticated using (public.is_library_admin()) with check (public.is_library_admin());

  drop policy if exists "Admins can read loan records" on public.loan_records;
  create policy "Admins can read loan records" on public.loan_records
    for select to authenticated using (public.is_library_admin());

  drop policy if exists "Public can read library settings" on public.library_settings;
  create policy "Public can read library settings" on public.library_settings
    for select to anon, authenticated using (true);
  drop policy if exists "Admins can update library settings" on public.library_settings;
  create policy "Admins can update library settings" on public.library_settings
    for update to authenticated using (public.is_library_admin()) with check (public.is_library_admin());

  grant select on public.books, public.news, public.works, public.library_settings to anon, authenticated;
  grant insert, update, delete on public.books, public.news, public.works to authenticated;
  grant update on public.library_settings to authenticated;
  grant select on public.admin_users to authenticated;
  grant select on public.loan_records to authenticated;

  create or replace function public.request_book_loan(
    p_book_id uuid,
    p_borrower_name text,
    p_grade text,
    p_major text,
    p_duration integer
  )
  returns uuid
  language plpgsql
  security definer
  set search_path = ''
  as $$
  declare
    v_book_title text;
    v_loan_id uuid;
  begin
    if length(trim(coalesce(p_borrower_name, ''))) < 2
      or length(trim(coalesce(p_grade, ''))) < 1
      or length(trim(coalesce(p_major, ''))) < 1
      or p_duration not in (3, 7, 14) then
      raise exception 'INVALID_LOAN_DETAILS';
    end if;

    update public.books
    set status = 'Dipinjam', updated_at = now()
    where id = p_book_id and status = 'Tersedia'
    returning title into v_book_title;

    if v_book_title is null then
      raise exception 'BOOK_NOT_AVAILABLE';
    end if;

    insert into public.loan_records (
      book_id, book_title, borrower_name, grade, major, duration_days, due_at
    )
    values (
      p_book_id,
      v_book_title,
      trim(p_borrower_name),
      trim(p_grade),
      trim(p_major),
      p_duration,
      now() + make_interval(days => p_duration)
    )
    returning id into v_loan_id;

    return v_loan_id;
  end;
  $$;

  create or replace function public.complete_book_loan(p_loan_id uuid)
  returns void
  language plpgsql
  security definer
  set search_path = ''
  as $$
  declare
    v_book_id uuid;
  begin
    if not public.is_library_admin() then
      raise exception 'ADMIN_ACCESS_REQUIRED';
    end if;

    update public.loan_records
    set status = 'Selesai', returned_at = now()
    where id = p_loan_id and status = 'Aktif'
    returning book_id into v_book_id;

    if not found then
      raise exception 'ACTIVE_LOAN_NOT_FOUND';
    end if;

    update public.books
    set status = 'Tersedia', updated_at = now()
    where id = v_book_id and status = 'Dipinjam';
  end;
  $$;

  revoke all on function public.request_book_loan(uuid, text, text, text, integer) from public;
  grant execute on function public.request_book_loan(uuid, text, text, text, integer) to anon, authenticated;
  revoke all on function public.complete_book_loan(uuid) from public;
  grant execute on function public.complete_book_loan(uuid) to authenticated;
