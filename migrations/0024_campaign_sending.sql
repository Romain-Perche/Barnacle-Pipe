-- SF-157: campaign sending (specs/sf-157-campaign-sending/plan.md §1). A draft gets a chosen segment and a state; a
-- started campaign gets one recipient row per person, made once when sending starts.
alter table campaigns
  add column segment_id bigint null references segments (id) on delete set null,
  add column state text not null default 'draft' check (state in ('draft','scheduled','sending','sent','stopped')),
  add column sender_id bigint null references users (id),
  add column scheduled_for timestamptz null,
  add column started_at timestamptz null,
  add column ended_at timestamptz null,
  add column stop_reason text null check (stop_reason in ('gmail_reconnect','gmail_disconnected','daily_limit','segment_deleted','sender_deactivated')),
  add column stop_args jsonb null,            -- {"toSend":150,"left":100} for daily_limit
  add column segment_snapshot jsonb null,     -- {name, summary, who: Line[], conditions: Line[]} at start
  add column lease_until timestamptz null,
  add column wait_until timestamptz null;
create index campaigns_due on campaigns (scheduled_for) where state = 'scheduled';
create index campaigns_sending on campaigns (id) where state = 'sending';

create table campaign_recipients (
  id bigserial primary key,
  campaign_id bigint not null references campaigns (id) on delete cascade,
  sender_id bigint not null references users (id),
  person_id bigint null references persons (id) on delete set null,
  position int not null,
  email text not null,                        -- blanked ('') when the person is deleted
  state text not null default 'waiting' check (state in ('waiting','sending','sent','failed','left_out')),
  reason text null check (reason in ('refused','unknown','unsubscribed','archived','deleted','no_email','hidden')),
  message_id text null,                       -- the CRM's own Message-ID, set at the claim
  gmail_id text null,
  claimed_at timestamptz null,
  done_at timestamptz null,
  unique (campaign_id, person_id)
);
alter table campaign_recipients enable row level security;
create index campaign_recipients_next on campaign_recipients (campaign_id, position) where state = 'waiting';
create index campaign_recipients_quota on campaign_recipients (sender_id, claimed_at);
