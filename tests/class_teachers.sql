-- Transactional tests for several teachers in one class. All fixtures are rolled back.
begin;
insert into public.teacher_emails(email, is_admin) values
('ct-main@example.invalid', false), ('ct-second@example.invalid', false),
('ct-outside@example.invalid', false), ('ct-admin@example.invalid', true), ('ct-gone@example.invalid', false);
insert into auth.users(id,email,raw_user_meta_data) values
('f0000000-0000-4000-8000-000000000001','ct-main@example.invalid','{"role":"teacher","full_name":"Main Teacher"}'),
('f0000000-0000-4000-8000-000000000002','ct-second@example.invalid','{"role":"teacher","full_name":"Second Teacher"}'),
('f0000000-0000-4000-8000-000000000003','ct-outside@example.invalid','{"role":"teacher","full_name":"Outside Teacher"}'),
('f0000000-0000-4000-8000-000000000004','ct-admin@example.invalid','{"role":"teacher","full_name":"Principal"}'),
('f0000000-0000-4000-8000-000000000005','ct-student@example.invalid','{"role":"student","full_name":"Kavin"}'),
('f0000000-0000-4000-8000-000000000006','ct-parent@example.invalid','{"role":"parent","full_name":"Kavin Amma"}'),
('f0000000-0000-4000-8000-000000000007','ct-waiting@example.invalid','{"role":"student","full_name":"Waiting"}'),
('f0000000-0000-4000-8000-000000000008','ct-gone@example.invalid','{"role":"teacher","full_name":"Gone Teacher"}');
-- Everyone but the waiting student is approved.
update public.profiles set approved = true where not approved and id <> 'f0000000-0000-4000-8000-000000000007';
update public.profiles set phone = '+61 400 000 006' where id = 'f0000000-0000-4000-8000-000000000006';
-- An account whose email has since been taken off the teacher list.
delete from public.teacher_emails where email = 'ct-gone@example.invalid';
insert into public.parent_links(parent_id,student_id) values('f0000000-0000-4000-8000-000000000006','f0000000-0000-4000-8000-000000000005');
insert into public.classes(id,name,teacher_id) values('f1000000-0000-4000-8000-00000000000a','Year 6','f0000000-0000-4000-8000-000000000001');
insert into public.submissions(id, student_id, title, original_text)
values('f2000000-0000-4000-8000-000000000001','f0000000-0000-4000-8000-000000000005','My school','எனது பள்ளி');

set local role authenticated;

-- A teacher who creates a class is its first and main teacher, and can delete it.
select set_config('request.jwt.claim.sub','f0000000-0000-4000-8000-000000000001',true);
do $$ declare cid uuid; begin
  insert into public.classes(name, teacher_id) values('Scratch', auth.uid()) returning id into cid;
  if (select array_agg(teacher_id) from public.class_teachers where class_id = cid)
     <> array['f0000000-0000-4000-8000-000000000001'::uuid] then raise exception 'Creator is not a teacher of the new class'; end if;
  delete from public.classes where id = cid;
  if exists (select 1 from public.class_teachers where class_id = cid) then raise exception 'Deleted class kept its teachers'; end if;
  if (select array_agg(teacher_id) from public.class_teachers where class_id='f1000000-0000-4000-8000-00000000000a')
     <> array['f0000000-0000-4000-8000-000000000001'::uuid] then raise exception 'Main teacher missing from the class'; end if;
  begin insert into public.class_teachers(class_id, teacher_id) values('f1000000-0000-4000-8000-00000000000a','f0000000-0000-4000-8000-000000000002');
    raise exception 'Teacher added someone without the function';
  exception when insufficient_privilege then null; end;
  perform set_config('ct.code', (select join_code from public.classes where id='f1000000-0000-4000-8000-00000000000a'), true);
end $$;

select set_config('request.jwt.claim.sub','f0000000-0000-4000-8000-000000000005',true);
select public.join_class(current_setting('ct.code'));

-- Wrong emails are refused; a good one adds the teacher and tells them.
select set_config('request.jwt.claim.sub','f0000000-0000-4000-8000-000000000001',true);
do $$ declare e text; begin
  foreach e in array array['nobody@example.invalid','ct-student@example.invalid','ct-gone@example.invalid'] loop
    begin perform public.add_class_teacher('f1000000-0000-4000-8000-00000000000a', e); raise exception 'Added %', e;
    exception when raise_exception then if sqlerrm not like 'No teacher account uses that email%' then raise; end if; end;
  end loop;
  if public.add_class_teacher('f1000000-0000-4000-8000-00000000000a', '  CT-Second@Example.invalid ') <> 'Second Teacher' then
    raise exception 'Adding a teacher did not return their name'; end if;
  begin perform public.add_class_teacher('f1000000-0000-4000-8000-00000000000a', 'ct-second@example.invalid'); raise exception 'Added twice';
  exception when raise_exception then if sqlerrm not like 'This teacher already teaches%' then raise; end if; end;
  if (select count(*) from public.class_teachers where class_id='f1000000-0000-4000-8000-00000000000a') <> 2 then raise exception 'Teacher list wrong'; end if;
  if (select count(*) from public.profiles where id='f0000000-0000-4000-8000-000000000002') <> 1 then raise exception 'Main teacher cannot see the added teacher'; end if;
end $$;

-- The added teacher does the class's daily work.
select set_config('request.jwt.claim.sub','f0000000-0000-4000-8000-000000000002',true);
do $$ declare aid uuid; begin
  if (select count(*) from public.notifications where title = 'You are now a teacher of Year 6') <> 1 then raise exception 'Added teacher was not told'; end if;
  if (select count(*) from public.classes) <> 1 then raise exception 'Added teacher cannot see the class'; end if;
  if (select count(*) from public.class_teachers) <> 2 then raise exception 'Added teacher cannot see the teacher list'; end if;
  if (select count(*) from public.profiles where id='f0000000-0000-4000-8000-000000000001') <> 1 then raise exception 'Added teacher cannot see the main teacher'; end if;
  if (select count(*) from public.class_members) <> 1 then raise exception 'Added teacher cannot see the roster'; end if;
  if (select full_name from public.profiles where id='f0000000-0000-4000-8000-000000000005') <> 'Kavin' then raise exception 'Added teacher cannot see the student'; end if;
  if (select phone from public.profiles where id='f0000000-0000-4000-8000-000000000006') is null then raise exception 'Added teacher cannot see the parent''s number'; end if;
  if (select count(*) from public.submissions) <> 1 then raise exception 'Added teacher cannot see the student''s writing'; end if;
  perform public.set_teacher_comment('f2000000-0000-4000-8000-000000000001', 'நன்று!');
  insert into public.activities(class_id, kind, title) values('f1000000-0000-4000-8000-00000000000a','homework','Week 1');
  insert into public.attendance(class_id, student_id, on_date, status)
    values('f1000000-0000-4000-8000-00000000000a','f0000000-0000-4000-8000-000000000005','2026-12-05','present');
  insert into public.assessments(class_id, title, max_mark) values('f1000000-0000-4000-8000-00000000000a','Test 1',20) returning id into aid;
  insert into public.marks(assessment_id, student_id, mark) values(aid,'f0000000-0000-4000-8000-000000000005',18);
  insert into public.reports(class_id, student_id, term) values('f1000000-0000-4000-8000-00000000000a','f0000000-0000-4000-8000-000000000005','Term 4');
  insert into storage.objects(bucket_id, name) values('homework','f1000000-0000-4000-8000-00000000000a/f3000000-0000-4000-8000-000000000001.pdf');
  -- …but cannot rename or delete the class, or choose its teachers.
  update public.classes set name = 'Renamed';
  delete from public.classes;
  if (select name from public.classes) <> 'Year 6' then raise exception 'Added teacher changed the class'; end if;
  begin perform public.add_class_teacher('f1000000-0000-4000-8000-00000000000a', 'ct-outside@example.invalid'); raise exception 'Added teacher added a teacher';
  exception when raise_exception then if sqlerrm not like 'Only the main teacher%' then raise; end if; end;
  begin perform public.remove_class_teacher('f1000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000001'); raise exception 'Added teacher removed the main teacher';
  exception when raise_exception then if sqlerrm not like 'Only the main teacher%' then raise; end if; end;
end $$;

-- The student and parent see both teachers; the teacher's comment reached them.
select set_config('request.jwt.claim.sub','f0000000-0000-4000-8000-000000000005',true);
do $$ begin
  if (select count(*) from public.class_teachers) <> 2 then raise exception 'Student cannot see the teacher list'; end if;
  if (select string_agg(p.full_name, ',' order by p.full_name) from public.class_teachers ct join public.profiles p on p.id = ct.teacher_id)
     <> 'Main Teacher,Second Teacher' then raise exception 'Student cannot see both teachers'' names'; end if;
  if (select teacher_comment from public.submissions) <> 'நன்று!' then raise exception 'Comment missing'; end if;
  begin perform public.add_class_teacher('f1000000-0000-4000-8000-00000000000a', 'ct-outside@example.invalid'); raise exception 'Student added a teacher';
  exception when raise_exception then if sqlerrm not like 'Only the main teacher%' then raise; end if; end;
  begin perform public.remove_class_teacher('f1000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000002'); raise exception 'Student removed a teacher';
  exception when raise_exception then if sqlerrm not like 'Only the main teacher%' then raise; end if; end;
end $$;
select set_config('request.jwt.claim.sub','f0000000-0000-4000-8000-000000000006',true);
do $$ begin
  if (select count(*) from public.class_teachers ct join public.profiles p on p.id = ct.teacher_id) <> 2 then raise exception 'Parent cannot see both teachers'; end if;
end $$;

-- A teacher of another class, and an account waiting for approval, see nothing.
select set_config('request.jwt.claim.sub','f0000000-0000-4000-8000-000000000003',true);
do $$ begin
  if (select count(*) from public.classes) + (select count(*) from public.class_teachers) + (select count(*) from public.class_members)
     + (select count(*) from public.activities) + (select count(*) from public.submissions) <> 0 then raise exception 'Outside teacher sees the class'; end if;
  if (select count(*) from public.profiles where id <> auth.uid()) <> 0 then raise exception 'Outside teacher sees other people'; end if;
  begin insert into public.activities(class_id, kind, title) values('f1000000-0000-4000-8000-00000000000a','homework','Not mine');
    raise exception 'Outside teacher posted to the class';
  exception when insufficient_privilege then null; end;
  begin perform public.remove_class_teacher('f1000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000002'); raise exception 'Outside teacher removed a teacher';
  exception when raise_exception then if sqlerrm not like 'Only the main teacher%' then raise; end if; end;
end $$;
select set_config('request.jwt.claim.sub','f0000000-0000-4000-8000-000000000007',true);
do $$ begin
  if (select count(*) from public.class_teachers) <> 0 then raise exception 'Waiting account sees teachers'; end if;
  begin perform public.add_class_teacher('f1000000-0000-4000-8000-00000000000a', 'ct-outside@example.invalid'); raise exception 'Waiting account added a teacher';
  exception when raise_exception then if sqlerrm not like 'Your account is waiting%' then raise; end if; end;
end $$;

-- The main teacher cannot be removed; removing the added teacher ends their access.
select set_config('request.jwt.claim.sub','f0000000-0000-4000-8000-000000000001',true);
do $$ begin
  begin perform public.remove_class_teacher('f1000000-0000-4000-8000-00000000000a', auth.uid()); raise exception 'Main teacher removed';
  exception when raise_exception then if sqlerrm not like 'The main teacher cannot be removed%' then raise; end if; end;
  perform public.remove_class_teacher('f1000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000002');
  begin perform public.remove_class_teacher('f1000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000002'); raise exception 'Removed twice';
  exception when raise_exception then if sqlerrm not like 'That teacher does not teach%' then raise; end if; end;
  -- Posts by a removed teacher stay with the class.
  if (select count(*) from public.activities) <> 1 then raise exception 'Removed teacher''s post disappeared'; end if;
end $$;
select set_config('request.jwt.claim.sub','f0000000-0000-4000-8000-000000000002',true);
do $$ begin
  if (select count(*) from public.classes) + (select count(*) from public.class_members) + (select count(*) from public.submissions)
     + (select count(*) from public.activities) + (select count(*) from storage.objects where bucket_id = 'homework') <> 0 then
    raise exception 'Removed teacher still sees the class'; end if;
  if (select count(*) from public.profiles where id in ('f0000000-0000-4000-8000-000000000005','f0000000-0000-4000-8000-000000000006')) <> 0 then
    raise exception 'Removed teacher still sees the family'; end if;
  begin insert into public.activities(class_id, kind, title) values('f1000000-0000-4000-8000-00000000000a','homework','After removal');
    raise exception 'Removed teacher posted';
  exception when insufficient_privilege then null; end;
  begin perform public.set_teacher_comment('f2000000-0000-4000-8000-000000000001', 'x'); raise exception 'Removed teacher commented';
  exception when raise_exception then if sqlerrm not like 'You can only comment%' then raise; end if; end;
end $$;

-- An added teacher can leave the class themselves.
select set_config('request.jwt.claim.sub','f0000000-0000-4000-8000-000000000001',true);
select public.add_class_teacher('f1000000-0000-4000-8000-00000000000a', 'ct-second@example.invalid');
select set_config('request.jwt.claim.sub','f0000000-0000-4000-8000-000000000002',true);
do $$ begin
  perform public.remove_class_teacher('f1000000-0000-4000-8000-00000000000a', auth.uid());
  if (select count(*) from public.classes) <> 0 then raise exception 'Teacher could not leave'; end if;
end $$;

-- The admin adds and removes teachers on any class, counts them, and moves the class.
select set_config('request.jwt.claim.sub','f0000000-0000-4000-8000-000000000004',true);
do $$ begin
  perform public.add_class_teacher('f1000000-0000-4000-8000-00000000000a', 'ct-second@example.invalid');
  perform public.add_class_teacher('f1000000-0000-4000-8000-00000000000a', 'ct-outside@example.invalid');
  if (select classes from public.admin_staff() where email = 'ct-second@example.invalid') <> 1 then raise exception 'Staff count misses added classes'; end if;
  perform public.remove_class_teacher('f1000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-000000000003');
  -- Moving the class to the added teacher makes them the main teacher; the old main teacher loses it.
  perform public.admin_reassign_class('f1000000-0000-4000-8000-00000000000a', 'ct-second@example.invalid');
  if (select array_agg(teacher_id) from public.class_teachers where class_id = 'f1000000-0000-4000-8000-00000000000a')
     <> array['f0000000-0000-4000-8000-000000000002'::uuid] then raise exception 'Moving the class left the wrong teachers'; end if;
end $$;
select set_config('request.jwt.claim.sub','f0000000-0000-4000-8000-000000000001',true);
do $$ begin
  if (select count(*) from public.classes) <> 0 then raise exception 'Old main teacher still sees the moved class'; end if;
end $$;
select set_config('request.jwt.claim.sub','f0000000-0000-4000-8000-000000000002',true);
do $$ begin
  update public.classes set name = 'Year 6 Tamil';
  if (select name from public.classes) <> 'Year 6 Tamil' then raise exception 'New main teacher cannot rename'; end if;
  perform public.add_class_teacher('f1000000-0000-4000-8000-00000000000a', 'ct-main@example.invalid');
end $$;

-- Removing a teacher's email takes them out of classes they were added to, not ones they lead.
select set_config('request.jwt.claim.sub','f0000000-0000-4000-8000-000000000004',true);
select public.admin_remove_teacher('ct-main@example.invalid');
select public.admin_remove_teacher('ct-second@example.invalid');
do $$ begin
  if (select array_agg(teacher_id) from public.class_teachers where class_id = 'f1000000-0000-4000-8000-00000000000a')
     <> array['f0000000-0000-4000-8000-000000000002'::uuid] then raise exception 'Removing teacher emails left the wrong teachers'; end if;
end $$;

-- Deleting the class, or the main teacher's account, removes its teacher list.
reset role;
delete from auth.users where id = 'f0000000-0000-4000-8000-000000000002';
do $$ begin
  if (select count(*) from public.classes) + (select count(*) from public.class_teachers) <> 0 then raise exception 'Teacher list left behind'; end if;
end $$;
select 'PASS: several teachers in a class, adding, removing, leaving, moving; fixtures rolled back' as result;
rollback;
