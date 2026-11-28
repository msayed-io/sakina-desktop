import React, { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { Share as NativeShare } from "@/services/platform";
import { getCurrentSession } from "@/services/auth-service";
import type { AuthUser } from "@/services/auth-service";
import {
  createSakeenahConversation,
  listSakeenahConversations,
  loadSakeenahMessages,
  type StoredConversation,
} from "@/services/sakeenah-ai-storage";
import {
  createSakeenahConversationShare,
  permanentlyDeleteSakeenahConversation,
  pinSakeenahConversation,
  revokeSakeenahConversationShare,
  renameSakeenahConversation,
  type ConversationShareResult,
} from "@/services/sakeenah-sharing";
import { supabaseKey, supabaseUrl } from "@/services/supabase-client";
import SakeenahLineSpinner from "@/components/SakeenahLineSpinner";
import { motion, AnimatePresence } from "motion/react";
import {
  ArrowUp,
  ChevronRight,
  MessageCirclePlus,
  X,
  Trash2,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  Check,
  Copy,
  Pencil,
  ThumbsUp,
  ThumbsDown,
  MoreVertical,
  Pin,
  Share2,
} from "lucide-react";
import type { HadithAttachmentContext } from "@/types/hadith.types";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import SakeenahAvatar from "@/components/SakeenahAvatar";


type Message = {
  id: string;
  role: "user" | "assistant" | "error";
  content: string;
  timestamp: Date;
  hadithAttachment?: HadithAttachmentContext | null;
  isNew?: boolean;
  isStreaming?: boolean;
};

type SakeenahAIScreenProps = {
  onBack: () => void;
  user: AuthUser;
  initialConversationId?: string | null;
  onInitialConversationConsumed?: () => void;
  initialHadithAttachment?: HadithAttachmentContext | null;
  onHadithAttachmentChange?: (attachment: HadithAttachmentContext | null) => void;
};

type WelcomeLine = {
  title: string;
  subtitle: string;
};

const HADITH_ATTACHMENT_STORAGE_KEY = "sakeenah_ai_hadith_attachments_v1";
type StoredHadithAttachment = { content: string; attachment: HadithAttachmentContext };
const IS_TAURI_RUNTIME = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
const NATIVE_AI_STREAM_EVENT = "sakina://sakeenah-ai-stream";

type NativeAiStreamEvent =
  | { type: "chunk"; data: string }
  | { type: "complete" }
  | { type: "error"; message: string; status?: number | null };

async function requestDesktopSakeenahAi(args: {
  url: string;
  apiKey: string;
  accessToken: string;
  body: string;
}): Promise<string> {
  const [{ invoke }, { listen }] = await Promise.all([
    import("@tauri-apps/api/core"),
    import("@tauri-apps/api/event"),
  ]);

  return new Promise<string>((resolve, reject) => {
    let payload = "";
    let settled = false;
    let cleanup: (() => void) | null = null;
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      cleanup?.();
      callback();
    };

    void listen<NativeAiStreamEvent>(NATIVE_AI_STREAM_EVENT, (event) => {
      const nativeEvent = event.payload;
      if (nativeEvent.type === "chunk") payload += nativeEvent.data;
      else if (nativeEvent.type === "complete") finish(() => resolve(payload));
      else finish(() => reject(new Error(nativeEvent.message)));
    }).then((unlisten) => {
      cleanup = unlisten;
      return invoke("sakeenah_ai_request", args);
    }).catch((error) => {
      finish(() => reject(error instanceof Error ? error : new Error(String(error))));
    });
  });
}

const readStoredHadithAttachments = (conversationId: string): StoredHadithAttachment[] => {
  try {
    const raw = localStorage.getItem(`${HADITH_ATTACHMENT_STORAGE_KEY}:${conversationId}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};
const saveStoredHadithAttachment = (conversationId: string, content: string, attachment: HadithAttachmentContext) => {
  try {
    const existing = readStoredHadithAttachments(conversationId);
    localStorage.setItem(`${HADITH_ATTACHMENT_STORAGE_KEY}:${conversationId}`, JSON.stringify([...existing, { content, attachment }]));
  } catch {
    // The request remains functional if local persistence is unavailable.
  }
};
const attachStoredHadithsToMessages = (conversationId: string, storedMessages: Array<{ role: string; content: string }>) => {
  const records = readStoredHadithAttachments(conversationId);
  const used = new Set<number>();
  return storedMessages.filter((message) => message.role === "user").map((message) => {
    const index = records.findIndex((record, recordIndex) => !used.has(recordIndex) && record.content === message.content);
    if (index === -1) return null;
    used.add(index);
    return records[index].attachment;
  });
};
const HadithAttachmentChip = ({
  attachment,
  removable,
  chipRef,
  onRemove,
}: {
  attachment: HadithAttachmentContext;
  removable: boolean;
  chipRef?: React.Ref<HTMLDivElement>;
  onRemove?: () => void;
}) => (
  <div ref={chipRef} className="sakeenah-hadith-chip-root" dir="ltr" aria-label="مرفق الحديث">
    <div className="sakeenah-hadith-chip">
      {attachment.bookTitle && <span className="sakeenah-hadith-chip-label">{attachment.bookTitle}</span>}
      {removable && onRemove && (
        <button type="button" className="sakeenah-hadith-chip-remove sk-rim" onClick={onRemove} aria-label="إزالة مرفق الحديث" title="إزالة المرفق">
          <X size={12} strokeWidth={2.2} />
        </button>
      )}
      <div className="sakeenah-hadith-chip-details">
        {(attachment.arabicNumber ?? attachment.hadithNumber) !== undefined && (
          <b>حديث رقم {(attachment.arabicNumber ?? attachment.hadithNumber)}</b>
        )}
        {attachment.chapterTitle && <small>{attachment.chapterTitle}</small>}
      </div>
    </div>
  </div>
);
// Legacy wide attachment card intentionally retained but detached from the composer.
const LegacyHadithAttachmentCard = ({ attachment, onRemove }: { attachment: HadithAttachmentContext; onRemove: () => void }) => (
  <div className="mb-2 flex items-center gap-2 rounded-[18px] border border-[var(--sk-accent)]/25 bg-[var(--sk-bg3)]/90 px-3 py-2 shadow-sm" dir="rtl" aria-label="مرفق الحديث القديم">
    <div className="min-w-0 flex-1">
      <div className="truncate text-[11px] font-black text-[var(--sk-accent)]">{attachment.bookTitle}</div>
      <div className="truncate text-[10px] font-bold text-[var(--sk-label2)]">{attachment.hadithNumber !== undefined && `حديث رقم [${attachment.hadithNumber}]`}</div>
    </div>
    <button type="button" onClick={onRemove} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--sk-label2)]" aria-label="إزالة المرفق القديم"><X size={14} /></button>
  </div>
);

const welcomeLines: WelcomeLine[] = [
  { title: "ما الذي تحب أن تعرفه اليوم؟", subtitle: "اسأل بهدوء عن القرآن أو الأذكار أو أحكام العبادة." },
  { title: "كيف نعين قلبك اليوم؟", subtitle: "ابدأ بسؤال شرعي واضح، وسنمضي فيه خطوة خطوة." },
  { title: "في أي أمر شرعي نبدأ معًا؟", subtitle: "مساحة هادئة للتعلّم والتدبّر وحسن الفهم." },
];

const getInitialWelcomeLineIndex = () => {
  const previous = Number.parseInt(localStorage.getItem("sakeenah_ai_welcome_line_index") ?? "-1", 10);
  return Number.isInteger(previous) && previous >= 0
    ? (previous + 1) % welcomeLines.length
    : 0;
};

const CodeBlock = ({ children }: { children: string }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(children.trim());
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="my-3 overflow-hidden border border-[var(--sk-sep)] bg-[var(--sk-bg3)] rounded-[22px] shadow-sm text-left" style={{ direction: 'ltr' }}>
      <div className="flex items-center justify-between px-4 py-2 bg-[var(--sk-cream)] border-b border-[var(--sk-sep)] text-[var(--sk-label2)] select-none">
        <span className="text-[10px] font-mono font-bold tracking-wider">CODE / TEXT</span>
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1 text-[var(--sk-label2)] hover:text-[var(--sk-accent)] transition-colors p-1 rounded-md cursor-pointer"
        >
          {copied ? <Check size={12} className="text-[var(--sk-accent)]" /> : <Copy size={12} />}
          <span className="text-[10px] font-bold">{copied ? "Copied!" : "Copy"}</span>
        </button>
      </div>
      <pre className="p-4 overflow-x-auto font-mono text-[12.5px] text-[var(--sk-label)] leading-relaxed">
        <code>{children}</code>
      </pre>
    </div>
  );
};

/* ─────────────────────────────────────────────────────────────
   إصلاح المسافات العمودية في ردود سَكِينَة AI
   ─────────────────────────────────────────────────────────────
   react-markdown يبثّ أسطرًا جديدة (text nodes) مخفية بين عناصر
   البلوك: بين الفقرات، وبين بنود القوائم، وداخل البنود نفسها.
   والخاصية white-space "موروثة"، لذلك أي whitespace-pre-wrap على
   حاوية خارجية كان يحوّل كل سطر من هذه الأسطر إلى سطر فارغ
   مرئي بارتفاع كامل (~22px لكل سطر). لهذا تم:
   1) قصر pre-wrap على عناصر النص نفسها فقط (p ومحتوى li).
   2) تطبيع النص الخام القادم من النموذج قبل تحويله لماركداون.
   3) إلغاء تراكم الهوامش داخل القوائم والاقتباسات.
   ───────────────────────────────────────────────────────────── */

const ListContext = React.createContext(false);

/** أسطر تحتوي مسافات "غير مرئية" فقط (NBSP/ZWSP...):
 *  CommonMark لا يعتبرها سطرًا فارغًا فتبقى داخل الفقرة نفسها
 *  وتُرندر مع pre-wrap كسطر شبح فارغ كامل الارتفاع. */
const GHOST_LINE = /^[ \t\u00A0\u200B\u200C\u200D\uFEFF]+$/gm;

/** مسافات لاحقة في نهاية السطر: يحوّلها الماركداون إلى <br/>
 *  ويُبقي معها "\n" في نص الفقرة، فيظهر كسران متتاليان مع pre-wrap. */
const TRAILING_SPACES = /[ \t]+$/gm;

/** تطبيع نص الرد قبل عرضه: توحيد نهايات الأسطر، إزالة المسافات
 *  اللاحقة، تحويل أسطر الشبح إلى فواصل فقرات حقيقية، وضغط
 *  الأسطر الفارغة المتتالية. لا يلمس كتل الشيفرة ``` المحمية. */
const normalizeMarkdownSpacing = (raw: string): string => {
  if (!raw) return raw;
  const segments = raw.split(/(```[\s\S]*?```)/g);
  return segments
    .map((segment) => {
      if (segment.startsWith("```")) return segment;
      return segment
        .replace(/\r\n?/g, "\n")
        .replace(TRAILING_SPACES, "")
        .replace(GHOST_LINE, "")
        .replace(/\n{3,}/g, "\n\n");
    })
    .join("")
    .trim();
};

const markdownComponents = {
  h1: ({ children }: any) => (
    <h1 className="text-[17px] font-display font-black text-[var(--sk-label)] mt-4 mb-2 text-right">
      {children}
    </h1>
  ),
  h2: ({ children }: any) => (
    <h2 className="text-[16px] font-display font-black text-[var(--sk-label)] mt-4 mb-2 text-right">
      {children}
    </h2>
  ),
  h3: ({ children }: any) => (
    <h3 className="text-[16px] font-display font-black text-[var(--sk-label)] mt-4 mb-2 text-right">
      {children}
    </h3>
  ),
  h4: ({ children }: any) => (
    <h4 className="text-[15px] font-display font-black text-[var(--sk-label)] mt-3 mb-1 text-right">
      {children}
    </h4>
  ),
  h5: ({ children }: any) => (
    <h5 className="text-[14px] font-display font-black text-[var(--sk-label)] mt-3 mb-1.5 text-right">
      {children}
    </h5>
  ),
  h6: ({ children }: any) => (
    <h6 className="text-[14px] font-display font-black text-[#2b1a10]/90 dark:text-[var(--sk-label)]/90 mt-3 mb-1.5 text-right">
      {children}
    </h6>
  ),
  p: ({ children }: any) => (
    <p 
      className="text-[14px] font-sans leading-relaxed text-[var(--sk-label)] mb-2 text-right break-words whitespace-pre-wrap"
      dir="auto"
      style={{ unicodeBidi: "plaintext" }}
    >
      {children}
    </p>
  ),
  strong: ({ children }: any) => (
    <strong className="font-display font-black text-[var(--sk-label)]">
      {children}
    </strong>
  ),
  a: ({ href, children }: any) => (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      referrerPolicy="no-referrer"
      className="text-[var(--sk-accent)] underline font-bold hover:text-[var(--sk-accent-bright)] transition-colors inline"
    >
      {children}
    </a>
  ),
  ul: ({ children }: any) => (
    <ListContext.Provider value={false}>
      <ul className="space-y-1.5 mb-3 list-none pr-1">{children}</ul>
    </ListContext.Provider>
  ),
  ol: ({ children }: any) => (
    <ListContext.Provider value={true}>
      <ol className="list-decimal list-inside space-y-1.5 mb-3 pr-2 text-right">{children}</ol>
    </ListContext.Provider>
  ),
  li: ({ children, ordered: orderedProp }: any) => {
    // خاصية ordered متوفرة في react-markdown v8 فقط؛
    // والـ Context يجعل الكشف صحيحًا مع أي إصدار أحدث دون تعديل.
    const orderedFromContext = React.useContext(ListContext);
    const ordered = orderedProp ?? orderedFromContext;
    // حذف أسطر \n الفاصلة التي يبثّها react-markdown داخل البنود
    // حتى لا تتحول لأسطر فارغة مرئية بسبب whitespace-pre-wrap.
    const compact = Array.isArray(children)
      ? children.filter((child: any) => typeof child !== "string" || child.trim() !== "")
      : children;
    if (ordered) {
      return (
        <li
          className="block w-full text-[14px] font-sans leading-relaxed text-[var(--sk-label)] text-right"
          dir="auto"
          style={{ unicodeBidi: "plaintext" }}
        >
          <span className="block whitespace-pre-wrap">{compact}</span>
        </li>
      );
    }
    return (
      <li
        className="flex items-start gap-2 text-[14px] font-sans leading-relaxed text-[var(--sk-label)]"
        dir="auto"
        style={{ unicodeBidi: "plaintext" }}
      >
        <span className="text-[var(--sk-accent)] mt-1.5 shrink-0 select-none text-[8px]">●</span>
        <span className="flex-1 text-right whitespace-pre-wrap">{compact}</span>
      </li>
    );
  },
  code: ({ className, children, ...props }: any) => {
    const isBlock = typeof children === 'string' && children.includes('\n');
    if (isBlock) {
      return <CodeBlock>{children}</CodeBlock>;
    }
    return (
      <code className="bg-[var(--sk-cream)] border border-[var(--sk-sep)] rounded-lg px-1.5 py-0.5 mx-0.5 font-mono text-[12.5px] text-[var(--sk-label)]">
        {children}
      </code>
    );
  },
  blockquote: ({ children }: any) => (
    <blockquote className="border-r-4 border-[var(--sk-accent)] pr-3 my-3 italic text-[var(--sk-label2)] text-right bg-[#f7f2ea]/40 dark:bg-[var(--sk-bg2)]/40 py-1 rounded-l-md">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="my-3 h-px border-0 bg-[var(--sk-sep)]" />,
  table: ({ children }: any) => (
    <div className="overflow-x-auto my-3 border border-[var(--sk-sep)] rounded-xl">
      <table className="w-full text-right border-collapse text-[13px]">
        {children}
      </table>
    </div>
  ),
  thead: ({ children }: any) => <thead className="bg-[var(--sk-bg2)] text-[var(--sk-label)] font-display font-black">{children}</thead>,
  tbody: ({ children }: any) => <tbody className="divide-y divide-[#e6dccf]/60 dark:divide-[var(--sk-sep)]/60">{children}</tbody>,
  tr: ({ children }: any) => <tr className="hover:bg-white/40 transition-colors">{children}</tr>,
  th: ({ children }: any) => <th className="p-2.5 font-display font-black border-b border-[var(--sk-sep)]">{children}</th>,
  td: ({ children }: any) => <td className="p-2.5 font-sans text-[#2b1a10]/90 dark:text-[var(--sk-label)]/90">{children}</td>,
};

const remarkPlugins = [remarkGfm];

const MarkdownRenderer = ({ content, animate = false, onComplete }: { content: string; animate?: boolean; onComplete?: () => void }) => {
  // تطبيع النص الخام قبل أي عرض: يعالج مخرجات النموذج نفسها
  // (أسطر شبح NBSP/ZWSP + مسافات لاحقة + 3 أسطر جديدة متتالية)
  // ويُطبق على البث الحي والرسائل المخزنة على حد سواء.
  const normalizedContent = useMemo(() => normalizeMarkdownSpacing(content), [content]);
  const [displayedText, setDisplayedText] = useState(animate ? "" : normalizedContent);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  useEffect(() => {
    if (!animate) {
      setDisplayedText(normalizedContent);
      return;
    }

    const words = normalizedContent.split(" ");
    let currentIdx = 0;
    
    setDisplayedText(words.slice(0, 1).join(" "));
    
    const interval = setInterval(() => {
      currentIdx++;
      if (currentIdx < words.length) {
        setDisplayedText(words.slice(0, currentIdx + 1).join(" "));
      } else {
        clearInterval(interval);
        onCompleteRef.current?.();
      }
    }, 35);

    return () => clearInterval(interval);
  }, [normalizedContent, animate]);

  return (
    /* الحاوية تُبقي white-space طبيعية بين البلوكات (أسطر \n المخفية
       التي يبثها react-markdown لا تظهر)، مع إلغاء تراكم الهوامش:
       - [&_li_p]:mb-0        → لا هامش فقرة داخل بنود القوائم (سواء
                                 كانت القائمة فضفاضة/loose أم مضغوطة).
       - [&_blockquote_p]:mb-1 → هوامش مضغوطة داخل الاقتباسات.
       - [&_td_p]:mb-0         → لا هوامش داخل خلايا الجداول.
       - [&>*:last-child]:mb-0 → آخر عنصر في الرسالة بلا هامش زائد
                                 قبل شريط الأزرار أو الرسالة التالية. */
    <div className="sakeenah-md-flow [&_li_p]:mb-0 [&_blockquote_p]:mb-1 [&_td_p]:mb-0 [&>*:last-child]:mb-0">
      <ReactMarkdown remarkPlugins={remarkPlugins} components={markdownComponents as any}>
        {displayedText}
      </ReactMarkdown>
    </div>
  );
};

// Clean Markdown and other non-spoken markers for high-quality Arabic Speech Synthesis
const cleanArabicTextForSpeech = (rawText: string) => {
  let text = rawText;
  
  // Strip code blocks completely
  text = text.replace(/```[\s\S]*?```/g, "");
  
  // Strip inline code
  text = text.replace(/`([^`]+)`/g, "$1");
  
  // Strip bold/italic markdown characters
  text = text.replace(/\*\*([^*]+)\*\*/g, "$1");
  text = text.replace(/\*([^*]+)\*/g, "$1");
  
  // Strip markdown links [text](url) -> only keep text
  text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
  
  // Strip bullet points, list items symbols, headings
  text = text.replace(/^[#\-\*\+\●\s]+/gm, "");
  
  // Strip HTML tags if any
  text = text.replace(/<[^>]*>/g, "");
  
  // Trim spaces and normalize whitespace
  return text.trim();
};

export const SakeenahAIScreen = React.memo(function SakeenahAIScreen({ onBack, user, initialConversationId, onInitialConversationConsumed, initialHadithAttachment, onHadithAttachmentChange }: SakeenahAIScreenProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputValue, setInputValue] = useState("");
  const [hadithAttachment, setHadithAttachment] = useState<HadithAttachmentContext | null>(initialHadithAttachment ?? null);
  const [isLoading, setIsLoading] = useState(false);
  const [feedback, setFeedback] = useState<Record<string, "like" | "dislike">>({});
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [copiedResponseId, setCopiedResponseId] = useState<string | null>(null);
  const [selectedResponseId, setSelectedResponseId] = useState<string | null>(null);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editingContent, setEditingContent] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const chatContainerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const inputAttachmentRef = useRef<HTMLDivElement>(null);
  const messageAttachmentRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const attachmentFlightRef = useRef<{ messageId: string; source: DOMRect } | null>(null);
  useEffect(() => { if (initialHadithAttachment) setHadithAttachment(initialHadithAttachment); }, [initialHadithAttachment]);
  const [isMultiline, setIsMultiline] = useState(false);
  const [longMsgs, setLongMsgs] = useState<Set<string>>(new Set());
  const [expandedMsgs, setExpandedMsgs] = useState<Set<string>>(new Set());
  const [welcomeLineIndex] = useState(getInitialWelcomeLineIndex);
  const [conversations, setConversations] = useState<StoredConversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isConversationsLoading, setIsConversationsLoading] = useState(true);
  const [isConversationLoading, setIsConversationLoading] = useState(false);
  const [storageError, setStorageErrorState] = useState<string | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const setStorageError = useCallback((message: string | null) => {
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    setStorageErrorState(message);
    noticeTimerRef.current = message ? window.setTimeout(() => {
      setStorageErrorState(null);
      noticeTimerRef.current = null;
    }, 5000) : null;
  }, []);
  useEffect(() => () => {
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
  }, []);
  const [openConversationMenuId, setOpenConversationMenuId] = useState<string | null>(null);
  const [renameTarget, setRenameTarget] = useState<StoredConversation | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<StoredConversation | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [shareResult, setShareResult] = useState<{ conversation: StoredConversation; result: ConversationShareResult } | null>(null);

  useEffect(() => {
    localStorage.setItem("sakeenah_ai_welcome_line_index", String(welcomeLineIndex));
  }, [welcomeLineIndex]);

  const refreshConversations = useCallback(async () => {
    const next = await listSakeenahConversations();
    setConversations(next);
    return next;
  }, []);

  const openConversation = useCallback(async (conversationId: string) => {
    if (isLoading) return;
    setIsConversationLoading(true);
    setStorageError(null);
    try {
      const storedMessages = await loadSakeenahMessages(conversationId);
      const storedAttachments = attachStoredHadithsToMessages(conversationId, storedMessages);
      let userMessageIndex = 0;
      setMessages(storedMessages.map((message) => ({
        id: message.id,
        role: message.role,
        content: message.content,
        timestamp: message.timestamp,
        hadithAttachment: message.role === "user" ? storedAttachments[userMessageIndex++] : null,
        isNew: false,
        isStreaming: false,
      })));
      setSelectedResponseId(null);
      setActiveConversationId(conversationId);
      setHadithAttachment(null);
      onHadithAttachmentChange?.(null);
      setIsDrawerOpen(false);
      cancelEditingUserMessage();
    } catch (error) {
      console.error("Failed to load Sakeenah conversation", error);
      setStorageError("تعذر فتح هذه المحادثة حاليًا.");
    } finally {
      setIsConversationLoading(false);
    }
  }, [isLoading, onHadithAttachmentChange]);

  useEffect(() => {
    const flight = attachmentFlightRef.current;
    if (!flight) return;
    const destination = messageAttachmentRefs.current[flight.messageId];
    if (!destination) return;
    attachmentFlightRef.current = null;
    const target = destination.getBoundingClientRect();
    destination.animate(
      [
        { opacity: 0, transform: `translate(${flight.source.left - target.left}px, ${flight.source.top - target.top}px) scale(.9)` },
        { opacity: 1, transform: "translate(0, 0) scale(1)" },
      ],
      { duration: 580, easing: "cubic-bezier(.2,.8,.2,1)", fill: "both" },
    );
  }, [messages]);

  useEffect(() => {
    let cancelled = false;
    setIsConversationsLoading(true);
    setMessages([]);
    setActiveConversationId(null);
    void refreshConversations()
      .catch((error) => {
        console.error("Failed to load Sakeenah conversations", error);
        if (!cancelled) setStorageError("تعذر تحميل المحادثات المحفوظة.");
      })
      .finally(() => {
        if (!cancelled) setIsConversationsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [refreshConversations]);

  useEffect(() => {
    if (!initialConversationId) return;
    void openConversation(initialConversationId)
      .then(() => onInitialConversationConsumed?.())
      .catch((error) => console.error("Failed to open forked Sakeenah conversation", error));
  }, [initialConversationId, onInitialConversationConsumed, openConversation]);

  const startNewConversation = useCallback(() => {
    if (isLoading) return;
    setMessages([]);
    setActiveConversationId(null);
    setHadithAttachment(null);
    onHadithAttachmentChange?.(null);
    setSelectedResponseId(null);
    setStorageError(null);
    cancelEditingUserMessage();
    setIsDrawerOpen(false);
  }, [isLoading, onHadithAttachmentChange]);

  const handleDeleteConversation = useCallback(async (conversationId: string) => {
    if (isLoading || actionLoading) return;
    setActionLoading(true);
    try {
      await permanentlyDeleteSakeenahConversation(conversationId);
      const next = await refreshConversations();
      setDeleteTarget(null);
      setOpenConversationMenuId(null);
      setStorageError(null);
      if (activeConversationId === conversationId) {
        if (next[0]) await openConversation(next[0].id);
        else startNewConversation();
      }
    } catch (error) {
      console.error("Failed to delete Sakeenah conversation", error);
      setStorageError("تعذر حذف المحادثة نهائيًا حاليًا.");
    } finally {
      setActionLoading(false);
    }
  }, [actionLoading, activeConversationId, isLoading, openConversation, refreshConversations, startNewConversation]);

  const handleShareConversation = useCallback(async (conversation: StoredConversation) => {
    if (actionLoading) return;
    setActionLoading(true);
    setOpenConversationMenuId(null);
    setStorageError("جاري إنشاء رابط مشاركة متاح للجميع...");
    try {
      const result = await createSakeenahConversationShare(conversation.id);
      setShareResult({ conversation, result });
      setStorageError("تم إنشاء رابط المشاركة. يمكنك مشاركته الآن.");

      try {
        if (false) {
          await NativeShare.share({
            title: conversation.title,
            text: `محادثة سكينة AI: ${conversation.title}`,
            url: result.url,
            dialogTitle: "مشاركة المحادثة",
          });
        } else if (typeof navigator.share === "function") {
          await navigator.share({
            title: conversation.title,
            text: `محادثة سكينة AI: ${conversation.title}`,
            url: result.url,
          });
        } else {
          await navigator.clipboard?.writeText(result.url);
        }
      } catch (shareError) {
        // إلغاء ورقة المشاركة الرسمية لا يعني فشل إنشاء الرابط؛ يبقى الرابط ظاهرًا في البطاقة.
        console.info("Share sheet closed", shareError);
      }
    } catch (error) {
      console.error("Failed to share Sakeenah conversation", error);
      setStorageError("تعذر إنشاء رابط المشاركة حاليًا. حاول مرة أخرى.");
    } finally {
      setActionLoading(false);
    }
  }, [actionLoading]);

  const handleRevokeShare = useCallback(async () => {
    if (!shareResult || actionLoading) return;
    setActionLoading(true);
    try {
      await revokeSakeenahConversationShare(shareResult.conversation.id);
      setShareResult(null);
      setStorageError("تم إلغاء رابط المشاركة.");
    } catch (error) {
      console.error("Failed to revoke Sakeenah conversation share", error);
      setStorageError("تعذر إلغاء رابط المشاركة حاليًا.");
    } finally {
      setActionLoading(false);
    }
  }, [actionLoading, shareResult]);

  const handlePinConversation = useCallback(async (conversation: StoredConversation) => {
    if (actionLoading) return;
    setActionLoading(true);
    setOpenConversationMenuId(null);
    try {
      const pinned = !conversation.pinnedAt;
      await pinSakeenahConversation(conversation.id, pinned);
      await refreshConversations();
      setStorageError(null);
    } catch (error) {
      console.error("Failed to pin Sakeenah conversation", error);
      setStorageError("تعذر تثبيت المحادثة حاليًا.");
    } finally {
      setActionLoading(false);
    }
  }, [actionLoading, refreshConversations]);

  const openRenameConversation = useCallback((conversation: StoredConversation) => {
    setOpenConversationMenuId(null);
    setRenameTarget(conversation);
    setRenameValue(conversation.title);
  }, []);

  const handleRenameConversation = useCallback(async () => {
    if (!renameTarget || !renameValue.trim() || actionLoading) return;
    setActionLoading(true);
    try {
      await renameSakeenahConversation(renameTarget.id, renameValue.trim());
      await refreshConversations();
      setRenameTarget(null);
      setRenameValue("");
      setStorageError(null);
    } catch (error) {
      console.error("Failed to rename Sakeenah conversation", error);
      setStorageError("تعذر إعادة تسمية المحادثة حاليًا.");
    } finally {
      setActionLoading(false);
    }
  }, [actionLoading, refreshConversations, renameTarget, renameValue]);

  const userName = useMemo(() => {
    const label = String(user.user_metadata?.full_name ?? user.user_metadata?.name ?? user.email?.split("@")[0] ?? "صديق سكينة").trim();
    return label.split(/\s+/)[0] || "صديق سكينة";
  }, [user]);


  // Auto-resize the textarea — professional scrollHeight approach
  const adjustTextareaHeight = useCallback(() => {
    if (!textareaRef.current) return;
    const el = textareaRef.current;
    el.style.height = 'auto';
    const scrollH = el.scrollHeight;
    const newH = Math.max(38, Math.min(scrollH, 130));
    el.style.height = `${newH}px`;
    setIsMultiline(scrollH > 38 || inputValue.includes("\n"));
  }, [inputValue]);

  useEffect(() => {
    adjustTextareaHeight();
  }, [adjustTextareaHeight]);

  // Auto-detect long messages
  useEffect(() => {
    const newLongMsgs = new Set<string>();
    messages.forEach(m => {
      if (m.role === 'user' && (m.content.length > 110 || m.content.split("\n").length > 3)) {
        newLongMsgs.add(m.id);
      }
    });
    setLongMsgs(newLongMsgs);
  }, [messages]);

  const toggleExpand = useCallback((msgId: string) => {
    setExpandedMsgs(prev => {
      const next = new Set(prev);
      if (next.has(msgId)) next.delete(msgId); else next.add(msgId);
      return next;
    });
  }, []);

  // Find the last assistant message index
  const lastAssistantMessageIndex = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "assistant") return i;
    }
    return -1;
  }, [messages]);

  const lastUserMessageId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "user") return messages[i].id;
    }
    return null;
  }, [messages]);

  const hasStreamingAssistantMessage = useMemo(
    () => messages.some((message) => message.role === "assistant" && message.isStreaming),
    [messages]
  );

  // Copy helper
  const handleCopyMsgContent = (msgId: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedResponseId(msgId);
    setTimeout(() => setCopiedResponseId(null), 2000);
  };

  // Text-To-Speech helper — fixed: waits for voices to load asynchronously
  const [ttsReady, setTtsReady] = useState(false);
  const [arabicVoice, setArabicVoice] = useState<SpeechSynthesisVoice | null>(null);

  useEffect(() => {
    if (!window.speechSynthesis) return;
    const synth = window.speechSynthesis;

    const loadVoices = () => {
      const voices = synth.getVoices();
      const ar = voices.find(v => v.lang.startsWith("ar")) || null;
      setArabicVoice(ar);
      setTtsReady(true);
    };

    // Chrome loads voices async
    if (synth.onvoiceschanged !== undefined) {
      synth.onvoiceschanged = loadVoices;
    }
    // Firefox & some browsers have voices ready immediately
    loadVoices();

    return () => { synth.onvoiceschanged = null; };
  }, []);

  const handleSpeech = useCallback((msgId: string, text: string) => {
    console.log('[TTS] === CLICK === msgId:', msgId, 'currentSpeaking:', speakingMsgId);

    const synth = window.speechSynthesis;
    if (!synth) {
      console.log('[TTS] FAIL: speechSynthesis not available');
      return;
    }
    console.log('[TTS] voices loaded:', synth.getVoices().length, 'speaking:', synth.speaking, 'pending:', synth.pending);

    // Toggle off if same message
    if (speakingMsgId === msgId) {
      console.log('[TTS] STOP requested');
      synth.cancel();
      setSpeakingMsgId(null);
      if (navigator.vibrate) navigator.vibrate(50);
      return;
    }

    // Clean text
    const clean = cleanArabicTextForSpeech(text);
    console.log('[TTS] cleaned text length:', clean.length, 'preview:', clean.substring(0, 60));
    if (!clean) {
      console.log('[TTS] FAIL: no text after cleaning');
      return;
    }

    // Cancel any current speech
    if (synth.speaking || synth.pending) {
      console.log('[TTS] cancelling current speech');
      synth.cancel();
    }

    // Create utterance
    const utterance = new SpeechSynthesisUtterance(clean);
    utterance.lang = 'ar';
    utterance.rate = 0.9;
    utterance.volume = 1;
    if (arabicVoice) {
      utterance.voice = arabicVoice;
      console.log('[TTS] voice:', arabicVoice.name, arabicVoice.lang);
    } else {
      console.log('[TTS] WARNING: no Arabic voice available');
    }

    utterance.onstart = () => {
      console.log('[TTS] STARTED');
      setSpeakingMsgId(msgId);
      if (navigator.vibrate) navigator.vibrate([50, 50, 50]);
    };
    utterance.onend = () => {
      console.log('[TTS] ENDED');
      setSpeakingMsgId(null);
    };
    utterance.onerror = (e) => {
      console.error('[TTS] ERROR:', e);
      setSpeakingMsgId(null);
    };

    // CRITICAL FIX: use requestAnimationFrame instead of setTimeout
    // - Chrome: cancel() needs next frame before speak() works
    // - Safari: requestAnimationFrame stays within user gesture window (~5s)
    // - setTimeout would break Safari's user gesture requirement
    requestAnimationFrame(() => {
      console.log('[TTS] calling speak()');
      synth.speak(utterance);
      console.log('[TTS] speak() done - speaking:', synth.speaking, 'pending:', synth.pending);
    });
  }, [speakingMsgId, arabicVoice]);

  // Cancel speech on unmount
  useEffect(() => {
    return () => {
      if (window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Retry/Regenerate last message
  const handleRetry = () => {
    const userMsgs = messages.filter(msg => msg.role === "user");
    if (userMsgs.length > 0) {
      const lastUserText = userMsgs[userMsgs.length - 1].content;
      setMessages(prev => {
        const cleaned = [...prev];
        const lastAiIdx = cleaned.map(msg => msg.role).lastIndexOf("assistant");
        if (lastAiIdx !== -1) {
          cleaned.splice(lastAiIdx, 1);
        }
        return cleaned;
      });
      handleSendMessage(lastUserText);
    }
  };

  // Auto scroll to bottom of chat safely using direct container scrolling
  useEffect(() => {
    if (chatContainerRef.current) {
      chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
    }
  }, [messages, isLoading]);

  const handleSendMessage = async (text: string, replaceUserMessageId?: string) => {
    const trimmed = text.trim();
    const attachmentSnapshot = hadithAttachment;
    if ((!trimmed && !attachmentSnapshot) || isLoading) return;

    const replaceIndex = replaceUserMessageId
      ? messages.findIndex((message) => message.id === replaceUserMessageId && message.role === "user")
      : -1;

    if (replaceUserMessageId && replaceIndex === -1) return;

    const userMsg: Message = {
      id: replaceUserMessageId || Math.random().toString(),
      role: "user",
      content: trimmed,
      timestamp: new Date(),
      hadithAttachment: attachmentSnapshot,
    };
    if (attachmentSnapshot && inputAttachmentRef.current) {
      attachmentFlightRef.current = { messageId: userMsg.id, source: inputAttachmentRef.current.getBoundingClientRect() };
    }

    const historyMessages = replaceUserMessageId
      ? [...messages.slice(0, replaceIndex), userMsg]
      : [...messages, userMsg];

    setMessages((prev) => {
      if (!replaceUserMessageId) return [...prev, userMsg];

      const currentIndex = prev.findIndex((message) => message.id === replaceUserMessageId && message.role === "user");
      return currentIndex === -1 ? prev : [...prev.slice(0, currentIndex), userMsg];
    });
    setInputValue("");
    if (attachmentSnapshot) {
      setHadithAttachment(null);
      onHadithAttachmentChange?.(null);
    }
    setSelectedResponseId(null);
    setIsLoading(true);

    const aiMsgId = Math.random().toString();

    try {
      let conversationId = activeConversationId;
      if (!conversationId) {
        const created = await createSakeenahConversation(trimmed.slice(0, 56));
        conversationId = created.id;
        setActiveConversationId(created.id);
        setConversations((prev) => [created, ...prev.filter((item) => item.id !== created.id)]);
      }
      if (attachmentSnapshot) saveStoredHadithAttachment(conversationId, trimmed, attachmentSnapshot);

      const normalizedSupabaseUrl = supabaseUrl?.replace(/\/$/, "");
      if (!normalizedSupabaseUrl || !supabaseKey) {
        throw new Error("لم يتم إعداد اتصال Supabase لوظائف سَكِينَة AI.");
      }

      const session = await getCurrentSession();
      if (!session?.access_token) {
        throw new Error("يجب تسجيل الدخول أولًا لاستخدام سكينة AI.");
      }

      const requestBody = JSON.stringify({ conversationId, message: trimmed, stream: true, ...(attachmentSnapshot ? { hadithContext: attachmentSnapshot } : {}) });
      let nativeResponse: string | null = null;
      let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
      if (IS_TAURI_RUNTIME) {
        nativeResponse = await requestDesktopSakeenahAi({
          url: `${normalizedSupabaseUrl}/functions/v1/sakeenah-ai`,
          apiKey: supabaseKey,
          accessToken: session.access_token,
          body: requestBody,
        });
      } else {
        const res = await fetch(`${normalizedSupabaseUrl}/functions/v1/sakeenah-ai`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: supabaseKey,
            Authorization: `Bearer ${session.access_token}`,
          },
          body: requestBody,
        });

        if (!res.ok) {
          throw new Error(`Failed to call Sakeenah AI (HTTP ${res.status})`);
        }
        reader = res.body?.getReader() ?? null;
      }

      const decoder = new TextDecoder("utf-8");
      if (!reader && nativeResponse === null) {
        throw new Error("Response body is not readable");
      }

      const aiMsg: Message = {
        id: aiMsgId,
        role: "assistant",
        content: "",
        timestamp: new Date(),
        isNew: false,
        isStreaming: true
      };

      setMessages((prev) => [...prev, aiMsg]);
      setIsLoading(false);

      let accumulatedContent = "";
      let buffer = "";
      let streamComplete = false;

      while (true) {
        const isNativeResponse = nativeResponse !== null;
        const { value, done } = nativeResponse !== null
          ? { value: new TextEncoder().encode(nativeResponse), done: false }
          : await reader!.read();
        nativeResponse = null;
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          const trimmedLine = line.trim();
          if (!trimmedLine) continue;
          if (trimmedLine.startsWith("data: ")) {
            const dataStr = trimmedLine.slice(6);
            if (dataStr === "[DONE]") {
              streamComplete = true;
              break;
            }
            let parsed: { text?: string; error?: string };
            try {
              parsed = JSON.parse(dataStr);
            } catch {
              throw new Error("Invalid AI stream response");
            }
            if (parsed.error) throw new Error("AI stream or response persistence failed");
            if (parsed.text) {
              accumulatedContent += parsed.text;
              setMessages((prev) =>
                prev.map((msg) =>
                  msg.id === aiMsgId ? { ...msg, content: accumulatedContent } : msg
                )
              );
            }
          }
        }
        if (isNativeResponse) break;
      }

      if (!streamComplete || !accumulatedContent.trim()) throw new Error("AI stream ended without a confirmed response");
      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === aiMsgId ? { ...msg, isStreaming: false } : msg
        )
      );
      setStorageError(null);
      void refreshConversations().catch((error) => console.error("Failed to refresh conversations", error));

    } catch (error) {
      console.error("Sakeenah AI error:", error);
      setMessages((prev) => {
        const reply = prev.find((item) => item.id === aiMsgId);
        const hasPartialReply = Boolean(reply?.content.trim());
        const next = hasPartialReply
          ? prev.map((item) => item.id === aiMsgId ? { ...item, isStreaming: false } : item)
          : prev.filter((item) => item.id !== aiMsgId);
        const errorMessage: Message = {
          id: `error-${aiMsgId}`,
          role: "error",
          content: hasPartialReply
            ? "توقفت الإجابة قبل اكتمالها، وقد لا تكون حُفظت. حاول مرة أخرى."
            : "تعذر الحصول على إجابة حاليًا. حاول مرة أخرى.",
          timestamp: new Date(),
        };
        return [...next, errorMessage];
      });
    } finally {
      setIsLoading(false);
    }
  };

  const startEditingUserMessage = (message: Message) => {
    if (isLoading || message.id !== lastUserMessageId) return;
    setEditingMessageId(message.id);
    setEditingContent(message.content);
  };

  const cancelEditingUserMessage = () => {
    setEditingMessageId(null);
    setEditingContent("");
  };

  const confirmEditingUserMessage = () => {
    if (!editingMessageId) return;

    const originalMessage = messages.find((message) => message.id === editingMessageId && message.role === "user");
    if (!originalMessage || editingContent === originalMessage.content || !editingContent.trim()) return;

    const messageId = editingMessageId;
    cancelEditingUserMessage();
    void handleSendMessage(editingContent, messageId);
  };

  return (
    <div dir="rtl" data-sakeenah-ai-screen="true" data-ai-mode={messages.length === 0 ? "empty" : "chat"} className="ai-screen mx-auto w-full max-w-[390px] px-5 pt-0 pb-4 font-sans bg-[var(--sk-bg)] h-screen relative flex flex-col overflow-hidden">
      
      {/* Background soft ambient shapes */}
      <div className="absolute top-[-20%] right-[-10%] w-[300px] h-[300px] bg-[#b88a4f]/5 dark:bg-[var(--sk-accent)]/5 rounded-full blur-[120px] pointer-events-none" />
        <div className="absolute bottom-[-10%] left-[-10%] w-[250px] h-[250px] bg-[#deab65]/5 dark:bg-[var(--sk-accent-bright)]/5 rounded-full blur-[100px] pointer-events-none" />
        {messages.length === 0 && (
          <div
            className="ai-empty-glow pointer-events-none absolute inset-x-0 bottom-0 z-0 h-[38vh] bg-gradient-to-t from-[#d8b27b]/55 dark:from-[var(--sk-gold-mid)]/55 via-[#d8b27b]/20 dark:via-[var(--sk-gold-mid)]/20 to-transparent"
            aria-hidden="true"
          />
        )}

      {/* ── FLOATING TOP HEADER ── */}
      <div className="desktop-capsule-rail z-[45]">
        <div className="flex items-center gap-2 pointer-events-auto">
          <button
            type="button"
            onClick={() => setIsDrawerOpen(true)}
            className="w-10 h-10 cut-crystal-capsule sk-rim rounded-full shadow-md text-[var(--sk-label)] hover:text-[var(--sk-accent)] hover:border-[#b88a4f]/40 dark:hover:border-[var(--sk-accent)]/40 hover:bg-white flex items-center justify-center active:scale-[0.95] transition-all duration-300 cursor-pointer"
            aria-label="فتح المحادثات المحفوظة"
            title="المحادثات المحفوظة"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <rect x="2.8" y="2.8" width="18.4" height="18.4" rx="5.2" stroke="currentColor" strokeWidth="2.4" />
              <path d="M7.4 7.3v9.4" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
            </svg>
          </button>
          <div className="cut-crystal-capsule sk-rim px-5 h-10 rounded-full shadow-md flex items-center justify-center gap-1.5 transition-all duration-300">
            <span className="text-[14.5px] font-display font-black whitespace-nowrap pt-0.5">سَكِينَة AI</span>
          </div>
        </div>

        <div className="flex items-center gap-2 pointer-events-auto">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={startNewConversation}
              className="w-10 h-10 cut-crystal-capsule sk-rim rounded-full shadow-md text-[var(--sk-label2)] hover:text-[var(--sk-accent)] hover:border-[#b88a4f]/40 dark:hover:border-[var(--sk-accent)]/40 hover:bg-white flex items-center justify-center active:scale-[0.95] transition-all duration-300 cursor-pointer"
              aria-label="بدء محادثة جديدة"
              title="محادثة جديدة"
            >
              <MessageCirclePlus size={17} strokeWidth={2.1} />
            </button>
          )}
          <button
            type="button"
            onClick={onBack}
            className="w-10 h-10 cut-crystal-capsule sk-rim rounded-full shadow-md text-[var(--sk-label)] hover:text-[var(--sk-accent)] hover:border-[#b88a4f]/40 dark:hover:border-[var(--sk-accent)]/40 hover:bg-white flex items-center justify-center active:scale-[0.95] transition-all duration-300 cursor-pointer"
            aria-label="رجوع"
          >
            <ChevronRight size={18} className="mr-0.5" />
          </button>
        </div>
      </div>

      <AnimatePresence>
        {isDrawerOpen && (
          <>
            <motion.button
              type="button"
              aria-label="إغلاق قائمة المحادثات"
              className="fixed inset-0 z-[55] bg-[#2b1a10]/18 dark:bg-[var(--sk-shade)]/18 backdrop-blur-[2px] cursor-default"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsDrawerOpen(false)}
            />
            <motion.aside
              dir="rtl"
              className="fixed inset-y-0 right-0 left-auto z-[60] flex w-[min(286px,calc(100vw-16px))] flex-col overflow-hidden rounded-l-[30px] rounded-r-none bg-[var(--sk-bg2)] shadow-[0_24px_70px_-20px_rgba(43,26,16,0.42)]"
              initial={{ opacity: 0, x: 18, scale: 0.995 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 18, scale: 0.995 }}
              transition={{ duration: 0.14, ease: [0.23, 1, 0.32, 1] }}
            >
              <div className="flex h-12 shrink-0 items-center justify-between px-4">
                <p className="text-[14px] font-display font-black text-[var(--sk-label)]">سَكِينَة AI</p>
                <button
                  type="button"
                  onClick={() => setIsDrawerOpen(false)}
                  className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--sk-label2)] transition-colors hover:bg-white hover:text-[var(--sk-label)] active:scale-95 cursor-pointer"
                  aria-label="إغلاق قائمة المحادثات"
                >
                  <X size={16} />
                </button>
              </div>

              <button
                type="button"
                onClick={startNewConversation}
                className="mx-3 mt-3 flex h-10 shrink-0 items-center justify-center gap-2 rounded-full bg-[var(--sk-accent)] px-4 text-[12px] font-display font-black text-[var(--sk-on-espresso)] shadow-sm transition-all hover:bg-[var(--sk-accent-deep3)] active:scale-[0.98] cursor-pointer"
              >
                <MessageCirclePlus size={16} />
                <span>محادثة جديدة</span>
              </button>

              <div className="flex-1 overflow-y-auto px-3 pb-4 pt-4 hide-scrollbar">
                {isConversationsLoading || isConversationLoading ? (
                  <div className="flex items-center justify-center gap-2 py-10 text-[12px] font-bold text-[var(--sk-label2)]">
                    <SakeenahLineSpinner size={16} color="var(--sk-accent)" label="جارٍ تحميل المحادثات" />
                    <span>جارٍ تحميل المحادثات</span>
                  </div>
                ) : conversations.length === 0 ? (
                  <div className="px-5 py-10 text-center text-[12px] font-bold leading-6 text-[var(--sk-label2)]">
                    لا توجد محادثات محفوظة بعد.
                    <br />ابدأ سؤالًا جديدًا وستظهر هنا.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {conversations.map((conversation) => (
                      <div
                        key={conversation.id}
                        className={`group relative flex items-center gap-1 rounded-[22px] px-3 py-2 transition-all ${
                          conversation.id === activeConversationId
                            ? "bg-[var(--sk-bg3)]"
                            : "hover:bg-[var(--sk-bg3)]"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => void openConversation(conversation.id)}
                          className="min-w-0 flex-1 text-right cursor-pointer"
                        >
                          <span className="flex items-center gap-1.5 truncate text-[12px] font-display font-black text-[var(--sk-label)]">
                            {conversation.pinnedAt && <Pin size={11} className="shrink-0 text-[var(--sk-accent)]" aria-label="مثبتة" />}
                            <span className="truncate">{conversation.title}</span>
                          </span>
                          <span className="mt-1 block text-[10px] font-bold text-[var(--sk-label2)]">
                            {conversation.lastMessageAt.toLocaleDateString("ar-EG", { day: "numeric", month: "short" })}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            setOpenConversationMenuId((current) => current === conversation.id ? null : conversation.id);
                          }}
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-all hover:bg-[#f5ebd9]/75 dark:hover:bg-[var(--sk-cream)]/75 cursor-pointer ${conversation.pinnedAt ? "text-[var(--sk-accent)]" : "text-[#7f6a55]/70 dark:text-[var(--sk-label2)]/70 hover:text-[var(--sk-label)]"}`}
                          aria-label={`إجراءات ${conversation.title}`}
                          title="إجراءات المحادثة"
                        >
                          {conversation.pinnedAt ? <Pin size={15} fill="currentColor" /> : <MoreVertical size={16} />}
                        </button>
                        <AnimatePresence>
                          {openConversationMenuId === conversation.id && (
                            <motion.div
                              initial={{ opacity: 0, scale: 0.96, y: -4 }}
                              animate={{ opacity: 1, scale: 1, y: 0 }}
                              exit={{ opacity: 0, scale: 0.96, y: -4 }}
                              transition={{ duration: 0.12 }}
                              className="!absolute left-2 top-10 z-[70] w-[184px] bg-[var(--sk-bg3)] rounded-[20px] shadow-2xl overflow-hidden p-1.5"
                            >
                              <button type="button" onClick={() => void handleShareConversation(conversation)} className="flex h-9 w-full items-center gap-2 rounded-[14px] px-3 text-right text-[11px] font-bold text-[var(--sk-label)] transition hover:bg-[var(--sk-cream)] cursor-pointer">
                                <Share2 size={14} className="text-[var(--sk-accent)]" />
                                <span>مشاركة المحادثة</span>
                              </button>
                              <button type="button" onClick={() => void handlePinConversation(conversation)} className="flex h-9 w-full items-center gap-2 rounded-[14px] px-3 text-right text-[11px] font-bold text-[var(--sk-label)] transition hover:bg-[var(--sk-cream)] cursor-pointer">
                                <Pin size={14} className={conversation.pinnedAt ? "fill-[var(--sk-accent)] text-[var(--sk-accent)]" : "text-[var(--sk-accent)]"} />
                                <span>{conversation.pinnedAt ? "إلغاء التثبيت" : "تثبيت"}</span>
                              </button>
                              <button type="button" onClick={() => openRenameConversation(conversation)} className="flex h-9 w-full items-center gap-2 rounded-[14px] px-3 text-right text-[11px] font-bold text-[var(--sk-label)] transition hover:bg-[var(--sk-cream)] cursor-pointer">
                                <Pencil size={14} className="text-[var(--sk-accent)]" />
                                <span>إعادة التسمية</span>
                              </button>
                              <button type="button" onClick={() => { setOpenConversationMenuId(null); setDeleteTarget(conversation); }} className="flex h-9 w-full items-center gap-2 rounded-[14px] px-3 text-right text-[11px] font-bold text-[var(--sk-label)] transition hover:bg-[var(--sk-cream)] cursor-pointer">
                                <Trash2 size={14} className="text-[var(--sk-accent)]" />
                                <span>حذف</span>
                              </button>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {shareResult && (
          <motion.div className="fixed inset-0 z-[90] flex items-center justify-center bg-[#2b1a10]/20 dark:bg-[var(--sk-shade)]/20 px-5 backdrop-blur-[3px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <motion.div dir="rtl" className="cut-crystal-panel w-full max-w-[360px] rounded-[28px] p-5" initial={{ opacity: 0, scale: 0.96, y: 8 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96, y: 8 }}>
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[15px] font-display font-black text-[var(--sk-label)]">تم إنشاء رابط المشاركة</p>
                  <p className="mt-1 text-[11px] font-bold text-[var(--sk-label2)]">يمكن لأي شخص يملك الرابط مشاهدة هذه المحادثة.</p>
                </div>
                <button type="button" onClick={() => setShareResult(null)} className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--sk-label2)] hover:bg-[var(--sk-cream)] cursor-pointer" aria-label="إغلاق"><X size={16} /></button>
              </div>
              <div className="cut-crystal-panel mt-4 flex items-center gap-2 rounded-[18px] p-2">
                <input readOnly value={shareResult.result.url} className="min-w-0 flex-1 bg-transparent px-2 text-left text-[10px] font-bold text-[var(--sk-label)] outline-none" dir="ltr" aria-label="رابط مشاركة المحادثة" />
                <button type="button" onClick={() => {
                  if (!navigator.clipboard) { setStorageError("تعذر نسخ رابط المشاركة."); return; }
                  void navigator.clipboard.writeText(shareResult.result.url)
                    .then(() => setStorageError("تم نسخ رابط المشاركة."))
                    .catch(() => setStorageError("تعذر نسخ رابط المشاركة."));
                }} className="flex h-9 shrink-0 items-center gap-1 rounded-full bg-[var(--sk-accent)] px-3 text-[11px] font-black text-[var(--sk-on-espresso)] hover:bg-[var(--sk-accent-deep3)] cursor-pointer"><Copy size={13} />نسخ</button>
              </div>
              <div className="mt-4 flex gap-2">
                <button type="button" onClick={() => setShareResult(null)} className="h-10 flex-1 rounded-full border border-[#b88a4f]/25 dark:border-[var(--sk-accent)]/25 text-[12px] font-black text-[var(--sk-label2)] hover:bg-[var(--sk-cream)] cursor-pointer">تم</button>
                <button type="button" onClick={() => void handleRevokeShare()} disabled={actionLoading} className="h-10 flex-1 rounded-full border border-red-200 text-[11px] font-black text-red-700 hover:bg-red-50 disabled:opacity-50 cursor-pointer">إلغاء الرابط</button>
              </div>
            </motion.div>
          </motion.div>
        )}
        {renameTarget && (
          <motion.div className="fixed inset-0 z-[90] flex items-center justify-center bg-[#2b1a10]/20 dark:bg-[var(--sk-shade)]/20 px-5 backdrop-blur-[3px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <motion.form dir="rtl" onSubmit={(event) => { event.preventDefault(); void handleRenameConversation(); }} className="cut-crystal-panel w-full max-w-[360px] rounded-[28px] p-5" initial={{ opacity: 0, scale: 0.96, y: 8 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96, y: 8 }}>
              <p className="text-[16px] font-display font-black text-[var(--sk-label)]">إعادة تسمية المحادثة</p>
              <input autoFocus value={renameValue} onChange={(event) => setRenameValue(event.target.value)} maxLength={160} className="cut-crystal-input mt-4 h-11 w-full rounded-[18px] px-4 text-right text-[13px] font-bold text-[var(--sk-label)] outline-none focus:border-[var(--sk-accent)]" aria-label="اسم المحادثة الجديد" />
              <div className="mt-4 flex gap-2">
                <button type="button" onClick={() => setRenameTarget(null)} className="h-10 flex-1 rounded-full border border-[var(--sk-linen)] text-[12px] font-black text-[var(--sk-label2)] hover:bg-[var(--sk-cream)] cursor-pointer">إلغاء</button>
                <button type="submit" disabled={!renameValue.trim() || actionLoading} className="h-10 flex-1 rounded-full bg-[var(--sk-accent)] text-[12px] font-black text-[var(--sk-on-espresso)] disabled:opacity-50 cursor-pointer">حفظ</button>
              </div>
            </motion.form>
          </motion.div>
        )}
        {deleteTarget && (
          <motion.div className="fixed inset-0 z-[90] flex items-center justify-center bg-[#2b1a10]/25 dark:bg-[var(--sk-shade)]/25 px-5 backdrop-blur-[3px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <motion.div dir="rtl" className="cut-crystal-panel w-full max-w-[360px] rounded-[28px] p-5" initial={{ opacity: 0, scale: 0.96, y: 8 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96, y: 8 }}>
              <div className="flex items-start gap-3"><div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[var(--sk-danger-deep)] to-[#6f2d29] text-white shadow-sm"><Trash2 size={18} /></div><div><p className="text-[16px] font-display font-black text-[var(--sk-label)]">حذف المحادثة نهائيًا؟</p><p className="mt-2 text-[12px] font-bold leading-6 text-[var(--sk-label2)]">سيتم حذف المحادثة وجميع رسائلها ورابط مشاركتها نهائيًا. لا يمكن التراجع عن هذا الإجراء.</p></div></div>
              <div className="mt-5 flex gap-2"><button type="button" onClick={() => setDeleteTarget(null)} disabled={actionLoading} className="h-10 flex-1 rounded-full border border-[var(--sk-linen)] text-[12px] font-black text-[var(--sk-label2)] hover:bg-[var(--sk-cream)] cursor-pointer">إلغاء</button><button type="button" onClick={() => void handleDeleteConversation(deleteTarget.id)} disabled={actionLoading} className="h-10 flex-1 rounded-full border border-[#8f3c35]/35 dark:border-[var(--sk-danger-deep)]/35 bg-gradient-to-br from-[var(--sk-danger-deep)] to-[#6f2d29] text-[12px] font-black text-white shadow-[0_10px_22px_-12px_rgba(111,45,41,0.9)] transition-[transform,filter] duration-150 hover:brightness-110 active:scale-[0.97] disabled:opacity-50 cursor-pointer">{actionLoading ? "جارٍ الحذف..." : "حذف نهائي"}</button></div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {storageError && (
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            role={storageError.startsWith("تعذر") ? "alert" : "status"}
            className={`app-toast ${storageError.startsWith("تعذر") ? "app-toast--error" : storageError.startsWith("تم") ? "app-toast--success" : "app-toast--info"}`}
          >
            <span className="app-toast__icon" aria-hidden="true">{storageError.startsWith("تعذر") ? "!" : storageError.startsWith("تم") ? "✓" : "•"}</span>
            <span>{storageError}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── MAIN CHAT AREA / EMPTY STATE ── */}
      <div className="flex-1 flex flex-col justify-between relative z-10 overflow-hidden">
        
        {messages.length === 0 ? (
          <div className="ai-empty-stage flex-1 overflow-hidden pt-24 pb-28">
            <AnimatePresence mode="wait">
              <motion.div
                key={welcomeLineIndex}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.28, ease: "easeOut" }}
                className="flex h-full flex-col items-center justify-center px-4 text-center"
              >
                <p className="text-[13px] font-bold text-[var(--sk-accent-deep)]">أهلًا بك، {userName}</p>
                <h1 className="mt-3 max-w-[330px] font-display text-[29px] font-black leading-[1.25] text-[var(--sk-label)]">
                  {welcomeLines[welcomeLineIndex].title}
                </h1>
                <p className="mt-3 max-w-[285px] text-[13px] font-bold leading-7 text-[var(--sk-label2)]">
                  {welcomeLines[welcomeLineIndex].subtitle}
                </p>
              </motion.div>
            </AnimatePresence>
          </div>
        ) : (
          /* Active Chat Thread */
          <div ref={chatContainerRef} className="ai-thread flex-1 overflow-y-auto px-1 pt-24 pb-36 space-y-4 scrollbar-thin hide-scrollbar">
            {messages.map((m, idx) => {
              if (m.role === "error") return (
                <div key={m.id} role="alert" className="ai-chat-error" dir="rtl">
                  <AlertCircle size={17} aria-hidden="true" />
                  <span>{m.content}</span>
                </div>
              );
              const isUser = m.role === "user";
              const isEditingThisMessage = isUser && editingMessageId === m.id;
              const canEditThisMessage = isUser && m.id === lastUserMessageId && !isLoading && !hasStreamingAssistantMessage;
              const hasEditedContent = isEditingThisMessage && editingContent !== m.content;
              const isEditingLongMessage = isEditingThisMessage && (
                longMsgs.has(m.id) || editingContent.length > 110 || editingContent.split("\n").length > 3
              );
              const isLastAI = !isUser && (selectedResponseId ? selectedResponseId === m.id : idx === lastAssistantMessageIndex) && m.isNew !== true && m.isStreaming !== true;
              return (
                <div
                  key={m.id}
                  className="w-full"
                >
                  <div
                    className={isUser ? "ai-user-row mr-auto max-w-[85%]" : "w-full"}
                  >
                    {!isUser && (
                      <div className="flex items-center gap-1.5 mb-2 text-[11px] font-display font-black text-[var(--sk-accent)] select-none">
                        <span>سكينة AI</span>
                      </div>
                    )}
                    
                    {isUser ? (
                      <>
                        {m.hadithAttachment && (
                          <HadithAttachmentChip
                            attachment={m.hadithAttachment}
                            removable={false}
                            chipRef={(node) => { messageAttachmentRefs.current[m.id] = node; }}
                          />
                        )}
                        <div className="relative text-right bg-gradient-to-br from-[var(--sk-shade)] to-[#3f281a] dark:bg-none dark:bg-[var(--sk-bg3)] text-[#fff9f1] dark:text-[var(--sk-label)] border border-[#2b1a10]/20 dark:border-transparent rounded-[28px] shadow-md transition-all duration-300 overflow-hidden">
                          {isEditingThisMessage ? (
                            <textarea
                              autoFocus
                              rows={isEditingLongMessage ? 7 : 3}
                              value={editingContent}
                              onChange={(event) => setEditingContent(event.target.value)}
                              aria-label="تعديل رسالة المستخدم"
                              className={`w-full resize-none bg-transparent p-4 text-right text-[14px] font-sans font-bold leading-relaxed text-[#fff9f1] outline-none placeholder:text-white/50 ${
                                isEditingLongMessage
                                  ? "min-h-[156px] max-h-[180px] overflow-y-auto overscroll-contain scroll-smooth"
                                  : "min-h-[92px] max-h-[130px] overflow-y-auto"
                              }`}
                            />
                          ) : (
                            <>
                              <div className={`p-4 transition-all duration-300 ease-in-out ${
                                longMsgs.has(m.id) && !expandedMsgs.has(m.id) ? "max-h-[105px] overflow-hidden relative" : "max-h-none"
                              }`}>
                                <p className="font-sans text-[14px] leading-relaxed font-bold whitespace-pre-wrap break-words">
                                  {m.content}
                                </p>
                                {longMsgs.has(m.id) && !expandedMsgs.has(m.id) && (
                                  <div className="absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-[var(--sk-shade)] via-[#2b1a10]/85 dark:from-[var(--sk-bg3)] dark:via-[var(--sk-bg3)]/85 to-transparent pointer-events-none rounded-b-[28px]" />
                                )}
                              </div>
                              {longMsgs.has(m.id) && (
                                <div className={`flex items-center justify-start ${!expandedMsgs.has(m.id) ? "absolute bottom-2.5 left-2.5 z-10" : "px-4 pb-3 pt-0"}`}>
                                  <button
                                    type="button"
                                    onClick={() => toggleExpand(m.id)}
                                    className="w-7 h-7 rounded-full bg-white/20 hover:bg-white/30 border border-white/25 flex items-center justify-center text-white cursor-pointer transition-all active:scale-90 shadow-md backdrop-blur-xs"
                                    title={expandedMsgs.has(m.id) ? "طي النص" : "توسيع النص"}
                                  >
                                    {expandedMsgs.has(m.id) ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                                  </button>
                                </div>
                              )}
                            </>
                          )}
                        </div>

                        {isEditingThisMessage ? (
                          <div dir="ltr" className="mt-2 flex items-center justify-start gap-3 px-1 text-[12px] font-bold">
                            <button
                              type="button"
                              disabled={!hasEditedContent || !editingContent.trim()}
                              onClick={confirmEditingUserMessage}
                              className={`inline-flex h-7 items-center justify-center rounded-full px-3 text-[12px] font-bold transition-all ${
                                hasEditedContent && editingContent.trim()
                                  ? "bg-[var(--sk-accent)] text-[var(--sk-on-espresso)] shadow-sm hover:bg-[var(--sk-accent-deep3)] active:scale-95 cursor-pointer"
                                  : "bg-[#e6dccf]/60 dark:bg-[var(--sk-sep)]/60 text-[#7f6a55]/40 dark:text-[var(--sk-label2)]/40 cursor-not-allowed"
                              }`}
                            >
                              تعديل
                            </button>
                            <button
                              type="button"
                              onClick={cancelEditingUserMessage}
                              className="text-[var(--sk-label2)] transition-colors hover:text-[var(--sk-label)] cursor-pointer"
                            >
                              إلغاء
                            </button>
                          </div>
                        ) : (
                          <div dir="ltr" className="mt-2 flex items-center justify-start gap-1">
                            {canEditThisMessage && (
                              <button
                                type="button"
                                onClick={() => startEditingUserMessage(m)}
                                className="inline-flex h-7 w-7 items-center justify-center text-[var(--sk-label2)] transition-colors hover:text-[var(--sk-accent)] active:scale-90 cursor-pointer"
                                title="تعديل الرسالة"
                              >
                                <Pencil size={13} />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleCopyMsgContent(m.id, m.content)}
                              className={`inline-flex h-7 w-7 items-center justify-center text-[var(--sk-label2)] transition-colors hover:text-[var(--sk-accent)] active:scale-90 cursor-pointer ${
                                copiedResponseId === m.id ? "text-emerald-600" : ""
                              }`}
                              title="نسخ الرسالة"
                            >
                              {copiedResponseId === m.id ? <Check size={13} /> : <Copy size={13} />}
                            </button>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="w-full text-right bg-transparent border-none shadow-none px-0 py-2 text-[var(--sk-label)]">
                        {/* مهم: لا تضع whitespace-pre-wrap على أي حاوية خارجية —
                            الخاصية موروثة وستحوّل أسطر \n الفاصلة بين البلوكات
                            إلى أسطر فارغة مرئية. pre-wrap مقصور على عناصر النص. */}
                        <div
                          tabIndex={m.isStreaming ? undefined : 0}
                          aria-label="رد سكينة AI؛ اضغط لإظهار أدوات الرد"
                          onClick={(event) => {
                            if (m.isStreaming || window.getSelection()?.toString() || (event.target as HTMLElement).closest("a,button")) return;
                            setSelectedResponseId(m.id);
                          }}
                          onKeyDown={(event) => {
                            if (!m.isStreaming && event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
                              event.preventDefault();
                              setSelectedResponseId(m.id);
                            }
                          }}
                        >
                          {m.content.trim() === "" && m.isStreaming ? (
                        <div className="flex items-center gap-1.5 py-3 justify-start">
                          <span className="w-2 h-2 rounded-full bg-[var(--sk-accent)] animate-bounce [animation-delay:-0.3s]"></span>
                          <span className="w-2 h-2 rounded-full bg-[var(--sk-accent)] animate-bounce [animation-delay:-0.15s]"></span>
                          <span className="w-2 h-2 rounded-full bg-[var(--sk-accent)] animate-bounce"></span>
                        </div>
                      ) : (
                        <MarkdownRenderer 
                          content={m.content} 
                          animate={m.isNew && !m.isStreaming} 
                          onComplete={() => {
                            setMessages((prev) =>
                              prev.map((msg) => (msg.id === m.id ? { ...msg, isNew: false } : msg))
                            );
                          }} 
                        />
                          )}
                        </div>
                        {isLastAI && (
                          <div
                            dir="ltr"
                            className="mt-4 flex w-full items-center justify-end gap-2 border-t border-[#e6dccf]/40 dark:border-[var(--sk-sep)]/40 pt-3 text-[var(--sk-label2)] select-none"
                          >
                            {/* Explicit LTR flex direction keeps this group on the physical right side. */}
                            <button
                              type="button"
                              onClick={() => setFeedback(prev => ({ ...prev, [m.id]: prev[m.id] === 'dislike' ? undefined : 'dislike' }))}
                              className={`inline-flex h-7 w-7 items-center justify-center text-[var(--sk-label2)] transition-all hover:text-red-500 active:scale-90 cursor-pointer ${
                                feedback[m.id] === 'dislike' ? 'text-red-600' : ''
                              }`}
                              title="لم يعجبني"
                            >
                              <ThumbsDown size={14} fill={feedback[m.id] === 'dislike' ? "currentColor" : "none"} />
                            </button>

                            <button
                              type="button"
                              onClick={() => setFeedback(prev => ({ ...prev, [m.id]: prev[m.id] === 'like' ? undefined : 'like' }))}
                              className={`inline-flex h-7 w-7 items-center justify-center text-[var(--sk-label2)] transition-all hover:text-[var(--sk-accent)] active:scale-90 cursor-pointer ${
                                feedback[m.id] === 'like' ? 'text-[var(--sk-accent)]' : ''
                              }`}
                              title="أعجبني"
                            >
                              <ThumbsUp size={14} fill={feedback[m.id] === 'like' ? "currentColor" : "none"} />
                            </button>

                            <button
                              type="button"
                              onClick={() => handleCopyMsgContent(m.id, m.content)}
                              className={`inline-flex h-7 w-7 items-center justify-center text-[var(--sk-label2)] transition-all hover:text-[var(--sk-accent)] active:scale-90 cursor-pointer ${
                                copiedResponseId === m.id ? "text-emerald-600" : ""
                              }`}
                              title="نسخ الإجابة"
                            >
                              {copiedResponseId === m.id ? (
                                <Check size={14} className="text-emerald-600" />
                              ) : (
                                <Copy size={14} />
                              )}
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {isLoading && (
              <div className="flex justify-start w-full pr-1 py-2 pl-12">
                <div className="relative inline-flex items-center gap-2">
                  <SakeenahAvatar animation="thinking" size={32} />
                  <span dir="ltr" className="text-[14px] font-display font-bold select-none thinking-shimmer">
                    Thinking
                  </span>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>
        )}

        {/* ── BACKGROUND UNDER INPUT BAR ── */}
        <div
          className={`ai-composer-backdrop fixed inset-x-0 bottom-0 z-10 pointer-events-none h-28 ${
            messages.length === 0
              ? "bg-gradient-to-t from-[#d8b27b]/55 dark:from-[var(--sk-gold-mid)]/55 via-[#d8b27b]/20 dark:via-[var(--sk-gold-mid)]/20 to-transparent"
              : "bg-gradient-to-t from-[var(--sk-bg)] via-[#ece7de]/80 dark:via-[var(--sk-bg)]/80 to-transparent"
          }`}
        />

        {/* ── FLOATING INPUT FIELD BAR ── */}
        <div className="ai-composer-dock fixed inset-x-0 bottom-0 z-20 flex justify-center pointer-events-none px-4 pb-4">
          <div className="ai-composer-shell w-full max-w-[390px] pointer-events-auto">
            {hadithAttachment && (
              <HadithAttachmentChip
                attachment={hadithAttachment}
                removable
                chipRef={inputAttachmentRef}
                onRemove={() => { setHadithAttachment(null); onHadithAttachmentChange?.(null); }}
              />
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendMessage(inputValue);
              }}
              className="ai-composer-pill sk-rim flex items-end gap-2 p-2 transition-shadow duration-300"
              style={{
                borderRadius: isMultiline ? '22px' : '9999px',
                overflow: 'hidden',
                transition: 'border-radius 0.3s ease',
              }}
            >
              <textarea
                ref={textareaRef}
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                placeholder="اسأل عن أي أمر فقهي أو شرعي..."
                disabled={isLoading || editingMessageId !== null}
                rows={1}
                className="flex-1 min-h-[38px] text-right bg-transparent border-none outline-none px-3 py-2 text-[13.5px] font-sans font-bold text-[var(--sk-label)] placeholder-[#7f6a55]/60 dark:placeholder-[var(--sk-label2)]/60 disabled:opacity-50 resize-none max-h-[130px] overflow-y-auto leading-relaxed break-words"
              />
              
              <motion.button
                whileTap={{ scale: 0.9 }}
                type="submit"
                disabled={(!inputValue.trim() && !hadithAttachment) || isLoading || editingMessageId !== null}
                className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-all duration-300 sk-rim ${
                  (inputValue.trim() || hadithAttachment) && !isLoading && editingMessageId === null
                    ? "bg-[var(--sk-accent)] text-[var(--sk-on-espresso)] shadow-md hover:bg-[var(--sk-accent-deep3)] active:scale-90 cursor-pointer"
                    : "bg-[#e8dfd4]/60 dark:bg-[var(--sk-ring-track)]/60 text-[#7f6a55]/40 dark:text-[var(--sk-label2)]/40 cursor-not-allowed"
                }`}
                aria-label="إرسال السؤال"
              >
                <ArrowUp size={15} strokeWidth={2.5} />
              </motion.button>
            </form>
            <div className="ai-composer-hint text-center mt-1.5 flex items-center justify-center gap-1 text-[10px] font-sans text-[#7f6a55]/80 dark:text-[var(--sk-label2)]/80 font-bold">
              <AlertCircle size={10} className="text-[var(--sk-accent)]" />
              <span>الإجابات تقتصر بدقة على القرآن الكريم والبخاري ومسلم.</span>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
});

export default SakeenahAIScreen;
