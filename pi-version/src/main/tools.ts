import { Type } from "typebox";
import { readFileSync, statSync } from "fs";
import type { AgentTool, AgentToolResult } from "@earendil-works/pi-agent-core";
import type { ImageContent } from "@earendil-works/pi-ai";
import type { WhatsAppBridge } from "./whatsapp-bridge.js";
import type { Database } from "./database.js";
import type { Attachment, AttachmentInfo, Message, SendConfirmRequest, SendConfirmResponse } from "../shared/types.js";
import { fetchHistory } from "./history-fetch.js";

// Limits for get_history. We only return the first few images to keep the
// model context reasonable, and skip overly large payloads.
const MAX_IMAGES_PER_CALL = 5;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MiB per image
const MAX_FILE_BYTES_FOR_SUMMARY = 32 * 1024 * 1024; // 32 MiB per file

export type AttachmentStore = () => Attachment[];

type ToolContent = AgentToolResult<void>["content"];
type ToolBlock = ToolContent[number];

function textResult(data: unknown): AgentToolResult<void> {
  return {
    content: [{ type: "text", text: JSON.stringify(data) }],
    details: undefined,
  };
}

function errorResult(error: string): AgentToolResult<void> {
  return {
    content: [{ type: "text", text: JSON.stringify({ status: "error", error }) }],
    details: undefined,
  };
}

function extractDigits(input: string): string {
  return input.replace(/[^0-9]/g, "");
}

function looksLikePhoneNumber(input: string): boolean {
  return extractDigits(input).length >= 6;
}

/** Compact one-line summary of a message used in the text header. */
function getMessageView(m: Message): string {
  const who = m.sender_name || m.sender_id || "?";
  const when = new Date(m.timestamp).toISOString();
  const dir = m.direction === "outgoing" ? "→" : "←";
  const tag = m.media_kind === "image" ? "[image]"
    : m.media_kind === "file" ? `[file:${m.media_mime || "?"}]`
    : "";
  const body = m.content || tag || (m.is_group ? "" : "");
  return `${dir} ${who} @ ${when}  ${body}`;
}

/**
 * Read an image from disk and produce a multimodal ImageContent block.
 * Returns null on any I/O error or when the file exceeds `maxBytes`.
 */
function loadImageBlock(path: string, mime: string, maxBytes: number): ImageContent | null {
  try {
    const size = statSync(path).size;
    if (size > maxBytes) return null;
    const buf = readFileSync(path);
    return { type: "image", data: buf.toString("base64"), mimeType: mime };
  } catch {
    return null;
  }
}

function describeFileBlock(m: Message, maxBytes: number): string | null {
  if (!m.media_path) return null;
  try {
    const size = statSync(m.media_path).size;
    if (size > maxBytes) {
      return `[file] ${m.media_filename || "?"} (${m.media_mime || "?"}, ${(size / 1024 / 1024).toFixed(1)} MiB) — too large to summarise, path: ${m.media_path}`;
    }
    return `[file] ${m.media_filename || "?"} (${m.media_mime || "?"}, ${size} bytes) saved at ${m.media_path}`;
  } catch {
    return `[file] ${m.media_filename || "?"} (${m.media_mime || "?"}) path: ${m.media_path} (unreadable)`;
  }
}

/**
 * Build the AgentToolResult content array for a chat history slice.
 * Layout: a single `text` header listing all messages, then one `image`
 * block per image message (up to `maxImages`), then inline file summaries
 * appended to the text block. The model sees both the text and the actual
 * image bytes via the multimodal `image_url` transport.
 */
function buildHistoryContent(
  messages: Message[],
  maxImages: number,
  maxImageBytes: number,
  maxFileBytes: number,
): ToolContent {
  const textLines = messages.map(getMessageView);
  const out: ToolBlock[] = [{ type: "text", text: textLines.join("\n") }];

  let imageCount = 0;
  let skippedImages = 0;
  let skippedLargeFiles = 0;
  const fileFootnotes: string[] = [];

  for (const m of messages) {
    if (m.media_kind === "image" && m.media_path && m.media_mime) {
      if (imageCount >= maxImages) {
        skippedImages += 1;
        continue;
      }
      const block = loadImageBlock(m.media_path, m.media_mime, maxImageBytes);
      if (!block) {
        skippedImages += 1;
        continue;
      }
      out.push(block);
      imageCount += 1;
    } else if (m.media_kind === "file") {
      const summary = describeFileBlock(m, maxFileBytes);
      if (summary) {
        if (summary.includes("too large to summarise")) skippedLargeFiles += 1;
        fileFootnotes.push(summary);
      }
    }
  }

  if (fileFootnotes.length > 0) {
    out.push({ type: "text", text: `\nFiles:\n${fileFootnotes.join("\n")}` });
  }
  if (skippedImages > 0) {
    out.push({ type: "text", text: `\n(${skippedImages} image(s) omitted — limit is ${maxImages} per call; call get_history again to see more.)` });
  }
  if (skippedLargeFiles > 0) {
    out.push({ type: "text", text: `\n(${skippedLargeFiles} file(s) exceeded the per-file size limit.)` });
  }

  return out;
}

// `AgentTool<any>` is kept to match the existing tool list shape (each tool
// has a distinct Static<TParameters> that the agent loop narrows downstream).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function createWhatsAppTools(bridge: WhatsAppBridge, db: Database, getAttachments: AttachmentStore, confirmSend: (req: SendConfirmRequest) => Promise<SendConfirmResponse>): AgentTool<any>[] {
  async function resolveContact(contact: string) {
    const normalized = contact.replace(/[\s\-().]+/g, "").trim();
    const matches = await bridge.findContact(normalized.length !== contact.trim().length ? normalized : contact);
    if (matches.length > 0) return { id: matches[0].id, name: matches[0].name };

    if (normalized !== contact.trim()) {
      const retryMatches = await bridge.findContact(contact);
      if (retryMatches.length > 0) return { id: retryMatches[0].id, name: retryMatches[0].name };
    }

    const digits = extractDigits(contact);
    if (!looksLikePhoneNumber(contact)) return null;
    const exists = await bridge.checkNumberExists(digits);
    if (!exists) return null;
    return { id: `${digits}@c.us`, name: contact.trim() };
  }

  const sendMessageTool: AgentTool<typeof SendMessageParams> = {
    name: "send_message",
    label: "Send WhatsApp Message",
    description: "Send a WhatsApp message to a contact by name or phone number. Accepts any format: +852 7117 1096, +85271171096, 852-7117-1096, etc. If the user uploaded files (images, PDFs, documents, videos, etc.) in this turn, they are automatically sent along with the message.",
    parameters: SendMessageParams,
    async execute(_toolCallId, { contact, message }) {
      const target = await resolveContact(contact);
      if (!target) return errorResult(`No contact found matching "${contact}"`);
      const { id: targetId, name: targetName } = target;

      const attachments = getAttachments();
      const attachmentInfos: AttachmentInfo[] = attachments
        .filter((a) => a.filePath)
        .map((a) => {
          const info: AttachmentInfo = { name: a.name, mimeType: a.mimeType };
          if (a.mimeType.startsWith("image/") && a.filePath) {
            try {
              const data = readFileSync(a.filePath);
              info.previewDataUrl = `data:${a.mimeType};base64,${data.toString("base64")}`;
            } catch {}
          }
          return info;
        });

      const response = await confirmSend({
        requestId: `confirm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        contactName: targetName,
        contactId: targetId,
        message,
        attachments: attachmentInfos,
      });

      if (!response.confirmed) {
        return textResult({ status: "cancelled", reason: "User cancelled the send" });
      }

      const rawMessage = response.editedMessage ?? message;
      const isFilePlaceholder = /^\s*[\[(].*[\])]\s*$/.test(rawMessage);
      const finalMessage = (attachmentInfos.length > 0 && isFilePlaceholder) ? "" : rawMessage;

      try {
        const results: Array<{ type: string; status: string; messageId?: string }> = [];
        let captionSent = false;

        for (const att of attachments) {
          if (!att.filePath) continue;
          const caption = captionSent ? "" : finalMessage;
          try {
            const fileMsg = await bridge.sendFile(targetId, att.filePath, att.mimeType, att.name, caption);
            db.insertMessage(fileMsg);
            results.push({ type: att.mimeType.split("/")[0], status: "ok", messageId: fileMsg.wa_msg_id });
            if (caption) captionSent = true;
          } catch (err) {
            results.push({ type: att.mimeType.split("/")[0], status: "error" });
          }
        }

        if (results.length === 0) {
          const msg = await bridge.sendMessage(targetId, finalMessage);
          db.insertMessage(msg);
          results.push({ type: "text", status: "ok", messageId: msg.wa_msg_id });
        }

        await bridge.openChat(targetId);
        return textResult({ status: "ok", to: targetName, results });
      } catch (err) {
        return errorResult(`Failed to send message: ${(err as Error).message}`);
      }
    },
  };

  const listChatsTool: AgentTool<typeof ListChatsParams> = {
    name: "list_chats",
    label: "List WhatsApp Chats",
    description: "List recent WhatsApp chats",
    parameters: ListChatsParams,
    async execute(_toolCallId, { limit }) {
      const chats = await bridge.listChats();
      return textResult({ chats: chats.slice(0, limit ?? 30) });
    },
  };

  const getHistoryTool: AgentTool<typeof GetHistoryParams> = {
    name: "get_history",
    label: "Get Chat History",
    description: "Get conversation history with a contact. Images are returned inline; files (PDF, documents) are summarised as text with the saved path so the UI can open them.",
    parameters: GetHistoryParams,
    async execute(_toolCallId, { contact, limit }) {
      const target = await resolveContact(contact);
      if (!target) return errorResult(`No contact found matching "${contact}"`);
      const { id: targetId, name: targetName } = target;
      const count = limit ?? 20;

      let messages: Message[];
      try {
        messages = await fetchHistory(bridge, db, targetId, count);
      } catch (err) {
        return errorResult(`get_history failed for "${targetName}" (${targetId}): ${(err as Error).message}`);
      }

      const content = buildHistoryContent(messages, MAX_IMAGES_PER_CALL, MAX_IMAGE_BYTES, MAX_FILE_BYTES_FOR_SUMMARY);
      return { content, details: undefined };
    },
  };

  const getStatsTool: AgentTool<typeof EmptyParams> = {
    name: "get_stats",
    label: "Message Statistics",
    description: "Get message statistics",
    parameters: EmptyParams,
    async execute() {
      return textResult(db.getStats());
    },
  };

  const getNewMessagesTool: AgentTool<typeof GetNewMessagesParams> = {
    name: "get_new_messages",
    label: "Get New Messages",
    description: "Get recent messages from the database. Use this to check for new incoming messages.",
    parameters: GetNewMessagesParams,
    async execute(_toolCallId, { limit }) {
      const messages = db.getRecentMessages(limit ?? 50);
      return textResult({ messages, count: messages.length });
    },
  };

  return [sendMessageTool, listChatsTool, getHistoryTool, getStatsTool, getNewMessagesTool];
}

const SendMessageParams = Type.Object({
  contact: Type.String({ description: "Contact name or phone number (e.g. +85261171096)" }),
  message: Type.String({ description: "Message text to send" }),
});

const ListChatsParams = Type.Object({
  limit: Type.Optional(Type.Number({ description: "Max chats to return", default: 30 })),
});

const GetHistoryParams = Type.Object({
  contact: Type.String({ description: "Contact name or phone number (e.g. +85261171096)" }),
  limit: Type.Optional(Type.Number({ description: "Number of messages to return", default: 20 })),
});

const GetNewMessagesParams = Type.Object({
  limit: Type.Optional(Type.Number({ description: "Number of recent messages to return", default: 50 })),
});

const EmptyParams = Type.Object({});
