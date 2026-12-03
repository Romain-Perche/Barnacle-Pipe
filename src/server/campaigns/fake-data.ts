// SF-157 fake data for /dev/fake-campaigns and the tests (only called after isFakeAllowed() by the dev page): campaign
// emails already sent by a user in the last 24 hours, and many fake people at once. Clearly fake names and addresses.
import { sql } from "@/server/db";

// A Sent campaign "Fake earlier campaign" by `senderId` with `n` sent recipient rows claimed at `at` (no person,
// addresses fake-recipient-<i>@fake.example): they count towards the sender's 1,000 in 24 hours.
export async function putEarlierCampaignEmails(senderId: number, n: number, at: Date): Promise<number> {
  return sql.begin(async (tx) => {
    const [c] = await tx<{ id: number }[]>`
      insert into campaigns (name, sender_name, subject, created_by, updated_by, state, sender_id, started_at, ended_at)
      select 'Fake earlier campaign', left(name, 100), 'Fake earlier campaign', id, id, 'sent', id, ${at}, ${at} from users where id = ${senderId}
      returning id::int as id`;
    await tx`
      insert into campaign_recipients (campaign_id, sender_id, person_id, position, email, state, claimed_at, done_at)
      select ${c.id}, ${senderId}, null, i, 'fake-recipient-' || i || '@fake.example', 'sent', ${at}, ${at} from generate_series(1, ${n}::int) i`;
    return c.id;
  });
}

// `n` people "Fake Bulk Person 0001"… with fake.example addresses and the label "Fake bulk" (made if missing).
export async function addBulkPeople(createdBy: number, n: number): Promise<number[]> {
  return sql.begin(async (tx) => {
    const [label] = await tx<{ id: number }[]>`
      with found as (select id from labels where name = 'Fake bulk' and removed_at is null),
           made as (insert into labels (name) select 'Fake bulk' where not exists (select 1 from found) returning id)
      select id::int as id from found union all select id::int as id from made`;
    const [{ start }] = await tx<{ start: number }[]>`select count(*)::int as start from persons where first_name = 'Fake Bulk'`;
    const rows = await tx<{ id: number; i: number }[]>`
      insert into persons (first_name, last_name, created_by, owner_id)
      select 'Fake Bulk', 'Person ' || lpad((${start} + i)::text, 4, '0'), ${createdBy}, ${createdBy} from generate_series(1, ${n}::int) i
      returning id::int as id, 0 as i`;
    const ids = rows.map((r) => r.id);
    await tx`
      insert into person_emails (person_id, email, position)
      select x, 'fake.bulk.' || x || '@fake.example', 0 from unnest(${ids}::bigint[]) x`;
    await tx`insert into person_labels (person_id, label_id) select x, ${label.id} from unnest(${ids}::bigint[]) x`;
    return ids;
  });
}
