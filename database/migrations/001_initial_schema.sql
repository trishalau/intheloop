-- InTheLoop — initial schema (Phase 1 preparation)
-- Target: Supabase PostgreSQL. Run order: 001 → 002.
-- Auth-linked tables reference auth.users (Supabase built-in).

-- 001: core tables =====================================================

-- Profiles: display metadata per user, linked to Supabase auth.
create table if not exists public.profiles (
    id uuid primary key references auth.users (id) on delete cascade,
    display_name text,
    preferred_language text not null default 'en',
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

-- User preferences: accessibility + module settings.
create table if not exists public.user_preferences (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.profiles (id) on delete cascade,
    text_size text not null default 'standard'
        check (text_size in ('standard', 'large', 'xlarge')),
    high_contrast boolean not null default false,
    reduced_motion boolean not null default false,
    speech_language text not null default 'en-US',
    tts_language text not null default 'en-US',
    tts_voice_uri text,
    tts_rate real not null default 1.0
        check (tts_rate between 0.5 and 1.5),
    notification_style text not null default 'banner'
        check (notification_style in ('banner', 'fullscreen')),
    vibration_enabled boolean not null default true,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (user_id)
);

-- Sound events (HearHome, Phase 2).
create table if not exists public.sound_events (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.profiles (id) on delete cascade,
    label text not null,
    confidence real not null,
    heard_at timestamptz not null,
    acknowledged boolean not null default false,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index if not exists idx_sound_events_user_time
    on public.sound_events (user_id, heard_at desc);

-- Conversations (TalkTogether, Phase 3).
create table if not exists public.conversations (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.profiles (id) on delete cascade,
    title text,
    language text not null default 'en-US',
    started_at timestamptz not null,
    ended_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index if not exists idx_conversations_user_time
    on public.conversations (user_id, started_at desc);

-- Transcript segments: one caption line within a conversation.
create table if not exists public.transcript_segments (
    id uuid primary key default gen_random_uuid(),
    conversation_id uuid not null references public.conversations (id) on delete cascade,
    speaker_label text,
    content text not null,
    is_final boolean not null default true,
    segment_started_at timestamptz not null,
    created_at timestamptz not null default now()
);
create index if not exists idx_transcript_segments_conversation
    on public.transcript_segments (conversation_id, segment_started_at);

-- Conversation summaries (AI-generated, Phase 3).
create table if not exists public.conversation_summaries (
    id uuid primary key default gen_random_uuid(),
    conversation_id uuid not null references public.conversations (id) on delete cascade,
    summary_type text not null default 'full'
        check (summary_type in ('full', 'catch_up_1', 'catch_up_5', 'catch_up_10')),
    topic text,
    key_points jsonb not null default '[]'::jsonb,
    decisions jsonb not null default '[]'::jsonb,
    questions jsonb not null default '[]'::jsonb,
    dates jsonb not null default '[]'::jsonb,
    action_items jsonb not null default '[]'::jsonb,
    created_at timestamptz not null default now(),
    unique (conversation_id, summary_type)
);

-- Voice messages (VoiceBridge, Phase 5).
create table if not exists public.voice_messages (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.profiles (id) on delete cascade,
    original_filename text not null,
    duration_seconds real,
    detected_language text,
    transcription text,
    translation text,
    summary text,
    important_info jsonb not null default '[]'::jsonb,
    suggested_replies jsonb not null default '[]'::jsonb,
    processed_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index if not exists idx_voice_messages_user_time
    on public.voice_messages (user_id, created_at desc);

-- Appointments (ClearVisit, Phase 5).
create table if not exists public.appointments (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.profiles (id) on delete cascade,
    appointment_type text not null
        check (appointment_type in
            ('clinic', 'banking', 'government', 'customer-service', 'education', 'workplace')),
    scheduled_at timestamptz,
    preparation_notes text,
    questions jsonb not null default '[]'::jsonb,
    summary text,
    follow_up_dates jsonb not null default '[]'::jsonb,
    action_items jsonb not null default '[]'::jsonb,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index if not exists idx_appointments_user_time
    on public.appointments (user_id, created_at desc);

-- Queue sessions (QueueSense, Phase 5).
create table if not exists public.queue_sessions (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.profiles (id) on delete cascade,
    queue_number integer not null,
    matched_at timestamptz,
    counter_number integer,
    announcements jsonb not null default '[]'::jsonb,
    started_at timestamptz not null,
    ended_at timestamptz,
    created_at timestamptz not null default now()
);
create index if not exists idx_queue_sessions_user_time
    on public.queue_sessions (user_id, started_at desc);

-- Saved phrases (SpeakForMe).
create table if not exists public.saved_phrases (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.profiles (id) on delete cascade,
    text text not null,
    is_favourite boolean not null default false,
    category text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index if not exists idx_saved_phrases_user
    on public.saved_phrases (user_id, created_at desc);

-- Video sessions (SignBridge, Phase 4).
create table if not exists public.video_sessions (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.profiles (id) on delete cascade,
    room_code text not null unique,
    started_at timestamptz,
    ended_at timestamptz,
    created_at timestamptz not null default now()
);

-- Sign vocabulary: supported + personalised signs (Phase 4).
create table if not exists public.sign_vocabulary (
    id uuid primary key default gen_random_uuid(),
    user_id uuid references public.profiles (id) on delete cascade,
    sign_label text not null,
    is_personal boolean not null default false,
    samples_count integer not null default 0,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index if not exists idx_sign_vocabulary_user
    on public.sign_vocabulary (user_id, sign_label);
