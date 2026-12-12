begin;
-- Production persistence for the EXISTING session/profile/course/lesson flow.
-- No browser restoration UI or new learning modes are introduced here.
create table public.learning_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  initial_input jsonb not null default '{}',
  confirmed_profile jsonb,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(id,user_id)
);
create table public.generation_runs (
  id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null, run_id uuid not null, parent_id uuid,
  kind text not null check(kind in ('request','generation','event')),
  operation text not null check(length(operation)<=100), model text,
  attempt integer check(attempt between 1 and 2),
  status text not null default 'started' check(status in ('started','completed','error')),
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(id,user_id), unique(id,session_id,user_id),
  foreign key(session_id,user_id) references public.learning_sessions(id,user_id) on delete cascade,
  foreign key(parent_id,session_id,user_id) references public.generation_runs(id,session_id,user_id) on delete cascade
);
create table public.learning_artifacts (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null, generation_id uuid not null,
  kind text not null check(kind in ('profile','course','lesson')), payload jsonb not null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(generation_id), foreign key(session_id,user_id) references public.learning_sessions(id,user_id) on delete cascade,
  foreign key(generation_id,session_id,user_id) references public.generation_runs(id,session_id,user_id) on delete cascade
);
create function public.feynman_touch_updated_at() returns trigger language plpgsql set search_path='' as $$
begin new.updated_at=now(); return new; end $$;
do $$ declare t text; begin
  foreach t in array array['learning_sessions','generation_runs','learning_artifacts'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from anon, authenticated',t);
    execute format('grant select,delete on public.%I to authenticated',t);
    execute format('create policy owner_read on public.%I for select to authenticated using ((select auth.uid())=user_id)',t);
    execute format('create policy owner_delete on public.%I for delete to authenticated using ((select auth.uid())=user_id)',t);
    execute format('create trigger touch_updated_at before update on public.%I for each row execute function public.feynman_touch_updated_at()',t);
    execute format('create index on public.%I(user_id,created_at desc)',t);
  end loop;
end $$;
grant usage on schema public to authenticated;
grant insert on public.learning_sessions to authenticated;
grant update(confirmed_profile) on public.learning_sessions to authenticated;
create policy owner_insert on public.learning_sessions for insert to authenticated with check((select auth.uid())=user_id);
create policy owner_update on public.learning_sessions for update to authenticated using((select auth.uid())=user_id) with check((select auth.uid())=user_id);
create index on public.generation_runs(session_id,created_at);
create index on public.learning_artifacts(session_id,kind);

-- RLS applies to these SECURITY INVOKER functions. They never take a caller-
-- supplied user ID. No service-role/secret key is needed for this foundation.
grant insert,update on public.generation_runs to authenticated;
grant insert on public.learning_artifacts to authenticated;
create policy owner_insert on public.generation_runs for insert to authenticated with check((select auth.uid())=user_id);
create policy owner_update on public.generation_runs for update to authenticated using((select auth.uid())=user_id) with check((select auth.uid())=user_id);
create policy owner_insert on public.learning_artifacts for insert to authenticated with check((select auth.uid())=user_id);
create function public.start_learning_run(p_id uuid,p_session uuid,p_run uuid,p_parent uuid,p_kind text,p_operation text,p_model text,p_attempt integer)
returns void language sql security invoker set search_path='' as $$
  insert into public.generation_runs(id,user_id,session_id,run_id,parent_id,kind,operation,model,attempt)
  values(p_id,auth.uid(),p_session,p_run,p_parent,p_kind,p_operation,p_model,p_attempt);
$$;
create function public.finish_learning_run(p_id uuid,p_status text,p_metadata jsonb,p_payload jsonb)
returns void language plpgsql security invoker set search_path='' as $$
declare r public.generation_runs; begin
  select * into r from public.generation_runs where id=p_id and user_id=auth.uid() for update;
  if not found then raise exception 'run_not_found'; end if;
  update public.generation_runs set status=p_status,metadata=p_metadata where id=p_id;
  if r.kind='request' and r.operation in ('profile','course','lesson') and p_status='completed' and p_payload is not null then
    insert into public.learning_artifacts(user_id,session_id,generation_id,kind,payload) values(auth.uid(),r.session_id,r.id,r.operation,p_payload);
  end if;
end $$;
revoke all on function public.start_learning_run(uuid,uuid,uuid,uuid,text,text,text,integer), public.finish_learning_run(uuid,text,jsonb,jsonb), public.feynman_touch_updated_at() from public,anon;
grant execute on function public.start_learning_run(uuid,uuid,uuid,uuid,text,text,text,integer), public.finish_learning_run(uuid,text,jsonb,jsonb) to authenticated;
commit;
