-- Tables used by the current form builder and event attendance export.
begin;
alter table public.students add column if not exists section text;
create table if not exists public.forms (
 id serial primary key, title text not null, description text, category text,
 status text not null default 'Draft', settings jsonb default '{}',
 created_by integer references public.users(id) on delete set null,
 created_at timestamptz default now(), updated_at timestamptz default now(),
 publish_date timestamptz, close_date timestamptz
);
create table if not exists public.form_questions (
 id serial primary key, form_id integer not null references public.forms on delete cascade,
 question text not null, type text not null, required boolean default false,
 order_no integer, validation jsonb, logic jsonb
);
create table if not exists public.question_options (
 id serial primary key, question_id integer not null references public.form_questions on delete cascade,
 option_text text not null, order_no integer
);
create table if not exists public.form_responses (
 id serial primary key, form_id integer not null references public.forms on delete cascade,
 student_id integer not null references public.students on delete cascade,
 status text, submitted_at timestamptz default now()
);
create table if not exists public.response_answers (
 id serial primary key, response_id integer not null references public.form_responses on delete cascade,
 question_id integer references public.form_questions on delete set null, answer text, file_path text
);
create table if not exists public.attendance (
 id serial primary key, student_id integer not null references public.students on delete cascade,
 event_id integer references public.events on delete cascade,
 timestamp timestamptz default now(), method text, status text, notes text
);
alter table public.forms enable row level security;
alter table public.form_questions enable row level security;
alter table public.question_options enable row level security;
alter table public.form_responses enable row level security;
alter table public.response_answers enable row level security;
alter table public.attendance enable row level security;
notify pgrst, 'reload schema';
commit;
