set role anon;
do $$ begin
  begin perform * from public.learning_sessions; raise exception 'FAIL: anonymous read permitted'; exception when insufficient_privilege then null; end;
  begin perform public.start_learning_run(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),null,'request','course',null,null); raise exception 'FAIL: anonymous RPC permitted'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false);
insert into public.learning_sessions(id,user_id) values('11111111-1111-4111-8111-111111111111',auth.uid());
select public.start_learning_run('22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111','33333333-3333-4333-8333-333333333333',null,'request','course',null,null);
select public.finish_learning_run('22222222-2222-4222-8222-222222222222','completed','{"durationMs":1}','{"course":{"title":"Fictional course"}}');
do $$ begin
  if (select count(*) from public.learning_artifacts)<>1 then raise exception 'FAIL: atomic output persistence'; end if;
  begin insert into public.learning_sessions(user_id) values('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'); raise exception 'FAIL: forged owner'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',false);
do $$ begin
  if exists(select 1 from public.learning_sessions) or exists(select 1 from public.generation_runs) or exists(select 1 from public.learning_artifacts) then raise exception 'FAIL: cross-user read'; end if;
  begin perform public.start_learning_run(gen_random_uuid(),'11111111-1111-4111-8111-111111111111',gen_random_uuid(),null,'request','course',null,null); raise exception 'FAIL: cross-user session linkage'; exception when foreign_key_violation then null; end;
  begin perform public.finish_learning_run('22222222-2222-4222-8222-222222222222','completed','{}','{}'); raise exception 'FAIL: cross-user finish'; exception when raise_exception then if sqlerrm<>'run_not_found' then raise; end if; end;
  delete from public.learning_sessions;
end $$;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false);
do $$ begin if (select count(*) from public.learning_sessions)<>1 then raise exception 'FAIL: cross-user delete'; end if; end $$;
delete from public.learning_sessions;
do $$ begin if exists(select 1 from public.generation_runs) or exists(select 1 from public.learning_artifacts) then raise exception 'FAIL: deletion cascade'; end if; end $$;
reset role;
select 'PASS: anonymous denial, ownership, atomic persistence, cross-user reads/writes/linkage and cascade deletion' as result;
