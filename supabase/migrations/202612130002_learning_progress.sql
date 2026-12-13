begin;

-- A course version belongs to its generation run, even after the profile is edited.
create table public.learning_course_positions (
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null,
  course_id uuid not null,
  week_index integer not null check (week_index between 0 and 51),
  lesson_index integer not null check (lesson_index between 0 and 2),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, course_id),
  foreign key (course_id, session_id, user_id)
    references public.generation_runs(id, session_id, user_id) on delete cascade
);

create table public.learning_lesson_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null,
  course_id uuid not null,
  week_index integer not null check (week_index between 0 and 51),
  lesson_index integer not null check (lesson_index between 0 and 2),
  notes text not null default '' check (char_length(notes) <= 12000),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, course_id, week_index, lesson_index),
  foreign key (course_id, session_id, user_id)
    references public.generation_runs(id, session_id, user_id) on delete cascade
);

create table public.learning_quiz_attempts (
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null,
  course_id uuid not null,
  week_index integer not null check (week_index between 0 and 51),
  lesson_index integer not null check (lesson_index between 0 and 2),
  id uuid not null,
  answers smallint[] not null check (
    array_ndims(answers) = 1 and cardinality(answers) between 2 and 4
    and array_position(answers, null) is null and answers <@ array[0,1,2,3]::smallint[]
  ),
  created_at timestamptz not null default now(),
  primary key (user_id, course_id, id),
  foreign key (course_id, session_id, user_id)
    references public.generation_runs(id, session_id, user_id) on delete cascade
);

create index learning_quiz_attempts_recent on public.learning_quiz_attempts
  (user_id, course_id, week_index, lesson_index, created_at desc, id desc);
create index learning_artifacts_lesson_course on public.learning_artifacts
  (session_id, (payload->>'courseId'), created_at) where kind = 'lesson';

do $$
declare table_name text;
begin
  foreach table_name in array array['learning_course_positions','learning_lesson_progress','learning_quiz_attempts'] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('revoke all on public.%I from public, anon, authenticated', table_name);
    execute format('grant select, insert on public.%I to authenticated', table_name);
    execute format('create policy owner_read on public.%I for select to authenticated using ((select auth.uid()) = user_id)', table_name);
    execute format('create policy owner_insert on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', table_name);
  end loop;

  foreach table_name in array array['learning_course_positions','learning_lesson_progress'] loop
    execute format('create policy owner_update on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', table_name);
    execute format('create trigger touch_updated_at before update on public.%I for each row execute function public.feynman_touch_updated_at()', table_name);
  end loop;
end $$;

-- PostgREST upserts update the submitted columns, including unchanged keys.
grant update (user_id, session_id, course_id, week_index, lesson_index) on public.learning_course_positions to authenticated;
grant update (user_id, session_id, course_id, week_index, lesson_index, notes, completed_at) on public.learning_lesson_progress to authenticated;

create view public.learning_course_completion with (security_invoker = true) as
select user_id, course_id, count(*)::integer as completed
from public.learning_lesson_progress where completed_at is not null group by user_id, course_id;

create view public.learning_latest_quiz_attempts with (security_invoker = true) as
select distinct on (user_id,course_id,week_index,lesson_index)
  user_id, course_id, week_index, lesson_index, id, answers
from public.learning_quiz_attempts
order by user_id,course_id,week_index,lesson_index,created_at desc,id desc;

revoke all on public.learning_course_completion, public.learning_latest_quiz_attempts from public, anon, authenticated;
grant select on public.learning_course_completion, public.learning_latest_quiz_attempts to authenticated;

commit;
