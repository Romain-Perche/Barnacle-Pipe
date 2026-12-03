-- SF-157 AI review data (crm_dev, after the seed): pipeline "Sales open pipe", Fake Person One/Two/Three (subscribed, one
-- address each, one open deal each), segment "Sales open" (open deals of that pipeline) and the draft "December update".
-- pg_temp.camp(name, segment) copies the draft under another name (returns its id).
insert into pipelines (name, position) values ('Sales open pipe', 95);
insert into stages (pipeline_id, name, position) select id, 'SO1', 1 from pipelines where name='Sales open pipe';
create or replace function pg_temp.p157(n text, mail text, creator int default 1, priv boolean default false) returns bigint language plpgsql as $$
declare pid bigint;
begin
  insert into persons (first_name, last_name, owner_id, created_by, consent, private) values ('Fake', n, creator, creator, 'subscribed', priv) returning id into pid;
  if mail is not null then insert into person_emails (person_id, email, position) values (pid, mail, 1); end if;
  insert into deals (title, stage_id, person_id, owner_id, created_by, private)
    values ('SO deal ' || n, (select s.id from stages s join pipelines p on p.id=s.pipeline_id where p.name='Sales open pipe'), pid, creator, creator, false);
  return pid;
end $$;
select null from pg_temp.p157('Person One', 'fake.person.one@example.test');
select null from pg_temp.p157('Person Two', 'fake.person.two@example.test');
select null from pg_temp.p157('Person Three', 'fake.person.three@example.test');
insert into segments (name, who, pipeline_id, deal_status, conditions, created_by, updated_by)
  select 'Sales open', 'pipeline', id, 'open', '[]', 1, 1 from pipelines where name='Sales open pipe';
insert into campaigns (name, sender_name, reply_to, subject, preview_text, content_kind, blocks, merge_links, created_by, updated_by)
  values ('December update', 'Ada Fake', '', 'What''s new, {{First name | there}}', 'Hi {{First name | there}} {{Last name | x}}, the December news',
          'blocks', '[{"type":"text","text":"Hello {{Full name}},\nThis is the fake December update."}]', '[]', 1, 1);
-- Helpers kept in crm_dev for the scripts: rv157_seg(name) makes a pipeline <name> pipe + stage + segment <name> (open
-- deals of it) and returns the segment id; rv157_person(seg name, last name, emails, consent, archived, creator, private,
-- deals) makes a person "Fake <last>" with open deals in that pipeline and returns the person id.
create or replace function rv157_seg(n text) returns bigint language plpgsql as $$
declare pl bigint; sid bigint;
begin
  insert into pipelines (name, position) values (n || ' pipe' || case when exists (select 1 from pipelines where name = n || ' pipe') then ' ' || (select count(*) from pipelines) else '' end, 100 + (select count(*) from pipelines)) returning id into pl;
  insert into stages (pipeline_id, name, position) values (pl, 'S1', 1);
  insert into segments (name, who, pipeline_id, deal_status, conditions, created_by, updated_by) values (n, 'pipeline', pl, 'open', '[]', 1, 1) returning id into sid;
  return sid;
end $$;
create or replace function rv157_person(seg text, ln text, emails text[], consent text default 'subscribed', archived boolean default false,
  creator int default 1, priv boolean default false, ndeals int default 1) returns bigint language plpgsql as $$
declare pid bigint; i int := 0; e text;
begin
  insert into persons (first_name, last_name, owner_id, created_by, consent, private, archived_at)
    values ('Fake', ln, creator, creator, consent, priv, case when archived then now() end) returning id into pid;
  foreach e in array emails loop i := i + 1; insert into person_emails (person_id, email, position) values (pid, e, i); end loop;
  for i in 1..ndeals loop
    insert into deals (title, stage_id, person_id, owner_id, created_by, private)
      values (seg || ' deal ' || ln || ' ' || i, (select s.id from stages s join pipelines p on p.id=s.pipeline_id join segments g on g.pipeline_id=p.id where g.name=seg limit 1), pid, creator, creator, false);
  end loop;
  return pid;
end $$;
