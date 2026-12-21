import type { Db } from './db.js';

export interface ChatMessage {
  id: number;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

/** Messages returned to a client opening the chat. */
export const CHAT_HISTORY_LIMIT = 50;

interface ChatRow {
  id: string | number;
  match_id: string;
  user_id: string;
  user_name: string;
  text: string;
  created_at: Date | string;
}

function toMessage(row: ChatRow): ChatMessage {
  return {
    id: Number(row.id),
    matchId: row.match_id,
    userId: row.user_id,
    userName: row.user_name,
    text: row.text,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export async function insertChatMessage(
  db: Db,
  input: { matchId: string; userId: string; text: string },
): Promise<ChatMessage> {
  const { rows } = await db.query<ChatRow>(
    `WITH inserted AS (
       INSERT INTO chat_messages (match_id, user_id, text) VALUES ($1, $2, $3)
       RETURNING id, match_id, user_id, text, created_at)
     SELECT i.id, i.match_id, i.user_id, u.name AS user_name, i.text, i.created_at
       FROM inserted i JOIN users u ON u.id = i.user_id`,
    [input.matchId, input.userId, input.text],
  );
  return toMessage(rows[0]!);
}

/** The latest messages of a match, oldest first. */
export async function listChatHistory(db: Db, matchId: string): Promise<ChatMessage[]> {
  const { rows } = await db.query<ChatRow>(
    `SELECT m.id, m.match_id, m.user_id, u.name AS user_name, m.text, m.created_at
       FROM chat_messages m JOIN users u ON u.id = m.user_id
      WHERE m.match_id = $1 ORDER BY m.id DESC LIMIT $2`,
    [matchId, CHAT_HISTORY_LIMIT],
  );
  return rows.map(toMessage).reverse();
}
