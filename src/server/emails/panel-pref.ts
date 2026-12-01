// SF-135: the user's folded / open choice for the email panel (column users.email_panel_folded).
import { sql } from "@/server/db";

export async function emailPanelFolded(userId: number): Promise<boolean> {
  const [row] = await sql<{ folded: boolean }[]>`select email_panel_folded as folded from users where id = ${userId}`;
  return row?.folded ?? false;
}

export async function setEmailPanelFolded(userId: number, folded: boolean): Promise<void> {
  await sql`update users set email_panel_folded = ${folded} where id = ${userId}`;
}
