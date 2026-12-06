-- Several teachers in one class.
-- The teacher who created a class stays its main teacher (classes.teacher_id):
-- only they rename or delete the class, and they choose its other teachers.
-- Every teacher of a class, main or added, does the class's daily work: diary,
-- attendance, marks, reports, listening, practice games, documents, invitations,
-- parents' phone numbers, and comments on their students' writing.
-- The school admin can add and remove teachers on any class.
-- Apply AFTER 20261118000000_weekly_homework.sql, then redeploy the
-- send-invites and notify-parents functions.
-- Every rule is enforced here with row level security, not in the website.

-- ---------------------------------------------------------------
-- Who teaches each class (the main teacher is always one of them)
-- ---------------------------------------------------------------
create table public.class_teachers (
  class_id   uuid not null references public.classes on delete cascade,
  teacher_id uuid not null references public.profiles on delete cascade,
  added_by   uuid references public.profiles on delete set null,
  added_at   timestamptz not null default now(),
  primary key (class_id, teacher_id)
);
create index class_teachers_teacher on public.class_teachers(teacher_id);

-- Every existing class keeps its teacher.
insert into public.class_teachers (class_id, teacher_id, added_by, added_at)
select id, teacher_id, teacher_id, created_at from public.classes
on conflict do nothing;

-- A new class gets its creator as a teacher. Moving a class to another main
-- teacher (Admin → Change teacher) takes it away from the old main teacher.
create function private.sync_main_teacher() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.teacher_id is not distinct from old.teacher_id then return new; end if;
    delete from public.class_teachers where class_id = new.id and teacher_id = old.teacher_id;
  end if;
  insert into public.class_teachers (class_id, teacher_id, added_by)
  values (new.id, new.teacher_id, coalesce((select id from public.profiles where id = auth.uid()), new.teacher_id))
  on conflict (class_id, teacher_id) do nothing;
  return new;
end $$;
revoke all on function private.sync_main_teacher() from public, anon, authenticated;
create trigger classes_main_teacher after insert or update of teacher_id on public.classes
  for each row execute function private.sync_main_teacher();

-- ---------------------------------------------------------------
-- Access helpers: "teacher of the class" now means any of its teachers.
-- Every policy built on these (diary, attendance, marks, reports, listening,
-- homework files, practice games, documents, students' writing, parents'
-- numbers, subscriptions) follows automatically.
-- ---------------------------------------------------------------
create or replace function private.is_class_teacher(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.class_teachers where class_id = cid and teacher_id = auth.uid())
$$;

create or replace function private.is_teacher_of(sid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.class_members m
                 join public.class_teachers ct on ct.class_id = m.class_id
                 where m.student_id = sid and ct.teacher_id = auth.uid())
$$;

-- Students see the names of all their teachers; parents those of their child's teachers.
create or replace function private.teaches_me(tid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.class_teachers ct
                 join public.class_members m on m.class_id = ct.class_id
                 where ct.teacher_id = tid and m.student_id = auth.uid())
$$;

create or replace function private.teaches_my_child(tid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.class_teachers ct
                 join public.class_members m on m.class_id = ct.class_id
                 join public.parent_links pl on pl.student_id = m.student_id
                 where ct.teacher_id = tid and pl.parent_id = auth.uid())
$$;

-- Teachers who share a class see each other's names.
create function private.teaches_with_me(tid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.class_teachers mine
                 join public.class_teachers theirs on theirs.class_id = mine.class_id
                 where mine.teacher_id = auth.uid() and theirs.teacher_id = tid)
$$;

create function private.is_main_teacher(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.classes where id = cid and teacher_id = auth.uid())
$$;

revoke all on function private.teaches_with_me(uuid), private.is_main_teacher(uuid) from public, anon;
grant execute on function private.teaches_with_me(uuid), private.is_main_teacher(uuid) to authenticated, service_role;

create policy profiles_select_co_teacher on public.profiles for select to authenticated
  using (private.teaches_with_me(id));
-- Added teachers see the class itself. Renaming and deleting stay with the main teacher.
create policy classes_select_teacher on public.classes for select to authenticated
  using (private.is_class_teacher(id));

-- ---------------------------------------------------------------
-- Row level security for the teacher list. It changes only through the
-- functions below.
-- ---------------------------------------------------------------
alter table public.class_teachers enable row level security;
create policy class_teachers_select on public.class_teachers for select to authenticated
  using (private.in_class(class_id) or private.is_admin());
create policy class_teachers_approved_only on public.class_teachers as restrictive for all to authenticated
  using (private.is_approved()) with check (private.is_approved());
revoke all on public.class_teachers from anon, authenticated;
grant select on public.class_teachers to authenticated;
grant all on public.class_teachers to service_role;

-- ---------------------------------------------------------------
-- Adding and removing teachers
-- ---------------------------------------------------------------
-- The main teacher, or the admin, adds a teacher by the email they signed up
-- with. It must be a teacher account whose email is still on the school's teacher list.
create function private.add_class_teacher(cid uuid, teacher_email text) returns text
language plpgsql security definer set search_path = '' as $$
declare c record; tch record;
begin
  select id, name, teacher_id into c from public.classes where id = cid;
  if c.id is null or not (c.teacher_id = auth.uid() or private.is_admin()) then
    raise exception 'Only the main teacher of the class or the school admin can add teachers.';
  end if;
  select p.id, p.full_name into tch
    from auth.users u join public.profiles p on p.id = u.id
   where lower(u.email) = lower(trim(teacher_email)) and p.role = 'teacher'
     and exists (select 1 from public.teacher_emails t where lower(t.email) = lower(u.email));
  if tch.id is null then
    raise exception 'No teacher account uses that email. Ask the admin to add it to the teacher list, and the teacher to sign up.';
  end if;
  insert into public.class_teachers (class_id, teacher_id, added_by)
  values (cid, tch.id, auth.uid())
  on conflict (class_id, teacher_id) do nothing;
  if not found then raise exception 'This teacher already teaches the class.'; end if;
  insert into public.notifications (user_id, kind, title, body, link)
  values (tch.id, 'system', left('You are now a teacher of ' || c.name, 200), '', '#/today');
  return coalesce(nullif(trim(tch.full_name), ''), lower(trim(teacher_email)));
end $$;

-- The main teacher, or the admin, removes an added teacher; an added teacher
-- can also leave the class. The main teacher stays until the admin moves the class.
create function private.remove_class_teacher(cid uuid, tid uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare c record;
begin
  select id, teacher_id into c from public.classes where id = cid;
  if c.id is null or not (c.teacher_id = auth.uid() or private.is_admin()
                          or (tid = auth.uid() and private.is_class_teacher(cid))) then
    raise exception 'Only the main teacher of the class or the school admin can remove teachers.';
  end if;
  if tid = c.teacher_id then
    raise exception 'The main teacher cannot be removed. The school admin can move the class to another teacher.';
  end if;
  delete from public.class_teachers where class_id = cid and teacher_id = tid;
  if not found then raise exception 'That teacher does not teach this class.'; end if;
end $$;

revoke all on function private.add_class_teacher(uuid, text), private.remove_class_teacher(uuid, uuid) from public, anon;
grant execute on function private.add_class_teacher(uuid, text), private.remove_class_teacher(uuid, uuid) to authenticated, service_role;

create function public.add_class_teacher(cid uuid, teacher_email text) returns text
language plpgsql security invoker set search_path = '' as $$
begin perform private.require_approved(); return private.add_class_teacher(cid, teacher_email); end $$;
create function public.remove_class_teacher(cid uuid, tid uuid) returns void
language plpgsql security invoker set search_path = '' as $$
begin perform private.require_approved(); perform private.remove_class_teacher(cid, tid); end $$;
revoke all on function public.add_class_teacher(uuid, text), public.remove_class_teacher(uuid, uuid) from public, anon;
grant execute on function public.add_class_teacher(uuid, text), public.remove_class_teacher(uuid, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------
-- Admin: the teacher list counts every class a teacher teaches, and removing
-- a teacher's email also takes them out of the classes they were added to.
-- ---------------------------------------------------------------
create or replace function private.admin_staff()
returns table (email text, is_admin boolean, user_id uuid, full_name text, classes bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return query
    select t.email, t.is_admin, p.id, p.full_name,
           (select count(*) from public.class_teachers ct where ct.teacher_id = p.id)
      from public.teacher_emails t
      left join auth.users u on lower(u.email) = lower(t.email)
      left join public.profiles p on p.id = u.id and p.role = 'teacher'
     order by lower(t.email);
end $$;

create or replace function private.admin_remove_teacher(old_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare e text := lower(trim(old_email));
begin
  perform private.require_admin();
  if e = (select lower(email) from auth.users where id = auth.uid()) then
    raise exception 'You cannot remove yourself.';
  end if;
  delete from public.teacher_emails where lower(email) = e;
  update public.profiles set is_admin = false where id in (select id from auth.users where lower(email) = e);
  -- Classes they were added to (not the ones they lead: move those first).
  delete from public.class_teachers ct
   using public.classes c
   where c.id = ct.class_id and ct.teacher_id <> c.teacher_id
     and ct.teacher_id in (select id from auth.users where lower(email) = e);
end $$;

notify pgrst, 'reload schema';
