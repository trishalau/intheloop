-- 002: row-level security ==============================================
-- Every user-owned table gets RLS with owner-only access.
-- (Applied after 001. Safe to re-run.)

alter table public.profiles            enable row level security;
alter table public.user_preferences    enable row level security;
alter table public.sound_events        enable row level security;
alter table public.conversations       enable row level security;
alter table public.transcript_segments enable row level security;
alter table public.conversation_summaries enable row level security;
alter table public.voice_messages      enable row level security;
alter table public.appointments        enable row level security;
alter table public.queue_sessions      enable row level security;
alter table public.saved_phrases       enable row level security;
alter table public.video_sessions      enable row level security;
alter table public.sign_vocabulary     enable row level security;

-- Profiles: owner can read/update their own row.
drop policy if exists "profiles owner read" on public.profiles;
create policy "profiles owner read" on public.profiles
    for select using (auth.uid() = id);
drop policy if exists "profiles owner update" on public.profiles;
create policy "profiles owner update" on public.profiles
    for update using (auth.uid() = id);

-- Helper pattern for all user-owned tables:
--   select/insert: auth.uid() = user_id
--   update/delete: auth.uid() = user_id
-- transcript_segments and conversation_summaries are owned via their
-- parent conversation's user.

do $$
declare
    t text;
begin
    foreach t in array array[
        'user_preferences', 'sound_events', 'conversations',
        'voice_messages', 'appointments', 'queue_sessions',
        'saved_phrases', 'video_sessions', 'sign_vocabulary'
    ]
    loop
        execute format(
            'drop policy if exists "%s owner select" on public.%I', t, t);
        execute format(
            'create policy "%s owner select" on public.%I
             for select using (auth.uid() = user_id)', t, t);
        execute format(
            'drop policy if exists "%s owner insert" on public.%I', t, t);
        execute format(
            'create policy "%s owner insert" on public.%I
             for insert with check (auth.uid() = user_id)', t, t);
        execute format(
            'drop policy if exists "%s owner update" on public.%I', t, t);
        execute format(
            'create policy "%s owner update" on public.%I
             for update using (auth.uid() = user_id)', t, t);
        execute format(
            'drop policy if exists "%s owner delete" on public.%I', t, t);
        execute format(
            'create policy "%s owner delete" on public.%I
             for delete using (auth.uid() = user_id)', t, t);
    end loop;
end $$;

-- transcript_segments: ownership via parent conversation.
drop policy if exists "transcript owner select" on public.transcript_segments;
create policy "transcript owner select" on public.transcript_segments
    for select using (
        exists (
            select 1 from public.conversations c
            where c.id = conversation_id and c.user_id = auth.uid()
        )
    );
drop policy if exists "transcript owner write" on public.transcript_segments;
create policy "transcript owner write" on public.transcript_segments
    for insert with check (
        exists (
            select 1 from public.conversations c
            where c.id = conversation_id and c.user_id = auth.uid()
        )
    );

-- conversation_summaries: ownership via parent conversation.
drop policy if exists "summaries owner select" on public.conversation_summaries;
create policy "summaries owner select" on public.conversation_summaries
    for select using (
        exists (
            select 1 from public.conversations c
            where c.id = conversation_id and c.user_id = auth.uid()
        )
    );
drop policy if exists "summaries owner write" on public.conversation_summaries;
create policy "summaries owner write" on public.conversation_summaries
    for insert with check (
        exists (
            select 1 from public.conversations c
            where c.id = conversation_id and c.user_id = auth.uid()
        )
    );

-- updated_at auto-touch trigger (applies to all tables with updated_at).
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
    new.updated_at = now();
    return new;
end $$;

do $$
declare
    t text;
begin
    foreach t in array array[
        'profiles', 'user_preferences', 'sound_events', 'conversations',
        'voice_messages', 'appointments', 'saved_phrases',
        'sign_vocabulary'
    ]
    loop
        execute format('drop trigger if exists trg_touch_%s on public.%I', t, t);
        execute format(
            'create trigger trg_touch_%s before update on public.%I
             for each row execute function public.touch_updated_at()', t, t);
    end loop;
end $$;
