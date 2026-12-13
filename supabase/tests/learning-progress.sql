set role anon;
do $$ begin
  begin perform * from public.learning_course_positions; raise exception 'FAIL: anonymous cursor read'; exception when insufficient_privilege then null; end;
  begin perform * from public.learning_lesson_progress; raise exception 'FAIL: anonymous notes read'; exception when insufficient_privilege then null; end;
  begin perform * from public.learning_quiz_attempts; raise exception 'FAIL: anonymous quiz read'; exception when insufficient_privilege then null; end;
end $$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false);
insert into public.learning_sessions(id,user_id) values('11111111-1111-4111-8111-111111111112',auth.uid());
select public.start_learning_run('22222222-2222-4222-8222-222222222224','11111111-1111-4111-8111-111111111112','33333333-3333-4333-8333-333333333334',null,'request','course',null,null);
insert into public.learning_course_positions(user_id,session_id,course_id,week_index,lesson_index)
values(auth.uid(),'11111111-1111-4111-8111-111111111112','22222222-2222-4222-8222-222222222224',0,0)
on conflict(user_id,course_id) do update set week_index=excluded.week_index,lesson_index=excluded.lesson_index;
insert into public.learning_course_positions(user_id,session_id,course_id,week_index,lesson_index)
values(auth.uid(),'11111111-1111-4111-8111-111111111112','22222222-2222-4222-8222-222222222224',1,0)
on conflict(user_id,course_id) do update set week_index=excluded.week_index,lesson_index=excluded.lesson_index;
insert into public.learning_lesson_progress(user_id,session_id,course_id,week_index,lesson_index,notes)
values(auth.uid(),'11111111-1111-4111-8111-111111111112','22222222-2222-4222-8222-222222222224',1,0,'My saved notes')
on conflict(user_id,course_id,week_index,lesson_index) do update set notes=excluded.notes;
insert into public.learning_lesson_progress(user_id,session_id,course_id,week_index,lesson_index,completed_at)
values(auth.uid(),'11111111-1111-4111-8111-111111111112','22222222-2222-4222-8222-222222222224',1,0,now())
on conflict(user_id,course_id,week_index,lesson_index) do update set completed_at=excluded.completed_at;
insert into public.learning_quiz_attempts(user_id,session_id,course_id,week_index,lesson_index,id,answers) values
  (auth.uid(),'11111111-1111-4111-8111-111111111112','22222222-2222-4222-8222-222222222224',1,0,'44444444-4444-4444-8444-444444444444',array[0,1]::smallint[]),
  (auth.uid(),'11111111-1111-4111-8111-111111111112','22222222-2222-4222-8222-222222222224',1,0,'44444444-4444-4444-8444-444444444445',array[1,0]::smallint[])
on conflict(user_id,course_id,id) do nothing;
insert into public.learning_quiz_attempts(user_id,session_id,course_id,week_index,lesson_index,id,answers)
values(auth.uid(),'11111111-1111-4111-8111-111111111112','22222222-2222-4222-8222-222222222224',1,0,'44444444-4444-4444-8444-444444444444',array[0,1]::smallint[])
on conflict(user_id,course_id,id) do nothing;
do $$ begin
  if (select week_index from public.learning_course_positions) is distinct from 1 then raise exception 'FAIL: cursor update'; end if;
  if not exists (select 1 from public.learning_lesson_progress where notes='My saved notes' and completed_at is not null) then raise exception 'FAIL: notes or completion lost'; end if;
  if (select count(*) from public.learning_quiz_attempts)<>2 then raise exception 'FAIL: attempts did not append idempotently'; end if;
  if (select completed from public.learning_course_completion) is distinct from 1 then raise exception 'FAIL: incorrect dashboard count'; end if;
  if (select answers from public.learning_latest_quiz_attempts) is distinct from array[1,0]::smallint[] then raise exception 'FAIL: latest quiz not restored'; end if;
end $$;

select set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',false);
do $$ begin
  if exists(select 1 from public.learning_course_positions) or exists(select 1 from public.learning_lesson_progress) or exists(select 1 from public.learning_quiz_attempts) then raise exception 'FAIL: cross-user progress read'; end if;
  if exists(select 1 from public.learning_course_completion) or exists(select 1 from public.learning_latest_quiz_attempts) then raise exception 'FAIL: cross-user summary read'; end if;
  update public.learning_lesson_progress set notes='overwrite';
  if found then raise exception 'FAIL: cross-user notes changed'; end if;
  begin
    insert into public.learning_course_positions(user_id,session_id,course_id,week_index,lesson_index)
      values(auth.uid(),'11111111-1111-4111-8111-111111111112','22222222-2222-4222-8222-222222222224',0,0);
    raise exception 'FAIL: cross-user course linkage';
  exception when foreign_key_violation then null; end;
end $$;

select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false);
delete from public.learning_sessions where id='11111111-1111-4111-8111-111111111112';
do $$ begin
  if exists(select 1 from public.learning_course_positions) or exists(select 1 from public.learning_lesson_progress) or exists(select 1 from public.learning_quiz_attempts) then raise exception 'FAIL: progress cascade'; end if;
end $$;
reset role;
select 'PASS: saved position, independent progress updates, quiz attempt history and isolation' as result;
