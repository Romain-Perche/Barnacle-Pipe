-- SF-135: whether a user keeps the email panel folded (per user, default open).
alter table users add column email_panel_folded boolean not null default false;
