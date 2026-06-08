export interface Message {
  id?: number;
  chat_id: string;
  sender_id: string;
  sender_name: string | null;
  content: string;
  direction: "incoming" | "outgoing";
  is_group: boolean;
  timestamp: number;
  wa_msg_id: string;
}

export interface ChatInfo {
  chat_id: string;
  name: string;
  is_group: boolean;
  unread_count: number;
}

export interface ContactMatch {
  id: string;
  name: string;
}

export interface MessageStats {
  total: number;
  by_contact: Array<{
    sender_id: string;
    sender_name: string;
    count: number;
  }>;
}
