-- SF-157 fix round 1: a scheduled campaign checked again when it starts; not ready → stopped with 'not_ready'.
alter table campaigns drop constraint campaigns_stop_reason_check;
alter table campaigns add constraint campaigns_stop_reason_check
  check (stop_reason in ('gmail_reconnect','gmail_disconnected','daily_limit','segment_deleted','sender_deactivated','not_ready'));
