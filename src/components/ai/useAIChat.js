// Offline DİA search and local history.
import { useState, useEffect, useRef, useCallback } from 'react';
import { loadSearchEngine, search, isLoaded, transliterateArabic } from './searchEngine';
import { isIrrelevant, buildIrrelevantResponse, buildFallbackResponse } from './promptBuilder';
import { AI_ENABLED } from '../../config/ai';

const HISTORY_KEY = 'ia-ai-history';
const HISTORY_MAX_CHATS = 5;
const HISTORY_MAX_BYTES = 500 * 1024; // 500 KB

// ─── Chat History Persistence (A5) ─────────────────────────────────

function loadHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const data = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data;
  } catch { return []; }
}

function saveHistory(chats) {
  try {
    // Keep only last N chats
    const trimmed = chats.slice(-HISTORY_MAX_CHATS);
    const json = JSON.stringify(trimmed);
    // Enforce size limit
    if (json.length > HISTORY_MAX_BYTES) {
      // Drop oldest chats until under limit
      let arr = [...trimmed];
      while (arr.length > 1 && JSON.stringify(arr).length > HISTORY_MAX_BYTES) {
        arr.shift();
      }
      localStorage.setItem(HISTORY_KEY, JSON.stringify(arr));
    } else {
      localStorage.setItem(HISTORY_KEY, json);
    }
  } catch { /* ignore — quota exceeded etc. */ }
}

function createChatSession(messages) {
  return {
    id: Date.now().toString(36),
    date: getToday(),
    messages: messages.map(m => ({
      role: m.role,
      text: m.text,
      sources: m.sources || [],
      time: m.time,
    })),
  };
}

export function useAIChat({ lang }) {
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [engineReady, setEngineReady] = useState(isLoaded());
  const [engineError, setEngineError] = useState(false);
  const [chatHistory, setChatHistory] = useState(loadHistory);
  const [activeChatId, setActiveChatId] = useState(null);
  const engineRef = useRef(null);

  // Save history when messages change (debounced on unmount or new chat)
  const saveCurrentChat = useCallback(() => {
    if (messages.length === 0) return;
    setChatHistory(prev => {
      const updated = activeChatId
        ? prev.map(c => c.id === activeChatId ? { ...c, messages: messages.map(m => ({ role: m.role, text: m.text, sources: m.sources || [], time: m.time })) } : c)
        : [...prev, createChatSession(messages)];
      saveHistory(updated);
      return updated;
    });
  }, [messages, activeChatId]);

  // Auto-save on message changes
  useEffect(() => {
    if (messages.length > 0) {
      saveCurrentChat();
    }
  }, [messages.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load last chat on mount
  useEffect(() => {
    const history = loadHistory();
    if (history.length > 0) {
      const last = history[history.length - 1];
      setMessages(last.messages);
      setActiveChatId(last.id);
      setChatHistory(history);
    }
  }, []);

  // ─── Initialize Search Engine (lazy) ──────────────────────────
  const initEngine = useCallback(async () => {
    if (engineRef.current || !AI_ENABLED) return;
    try {
      setEngineError(false);
      engineRef.current = await loadSearchEngine();
      setEngineReady(true);
    } catch (err) {
      console.error('[AI] Engine init failed:', err);
      setEngineError(true);
    }
  }, []);

  // ─── Send Message ─────────────────────────────────────────────
  const sendMessage = useCallback(async (text) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    // Add user message
    setMessages(prev => [...prev, {
      role: 'user',
      text: trimmed,
      time: Date.now(),
    }]);

    // Client-side irrelevance filter
    if (isIrrelevant(trimmed)) {
      const response = buildIrrelevantResponse(lang);
      setMessages(prev => [...prev, {
        role: 'assistant',
        text: response.answer,
        sources: [],
        relevant: false,
        time: Date.now(),
      }]);
      return;
    }

    setLoading(true);

    try {
      // 1. Search chunks
      let results = [];
      if (engineRef.current) {
        const searchQuery = /[\u0600-\u06FF]/.test(trimmed)
          ? transliterateArabic(trimmed) + ' ' + trimmed
          : trimmed;
        results = search(engineRef.current, searchQuery, 8);
      }

      const result = buildFallbackResponse(results, lang);
      setMessages(prev => [...prev, {
        role: 'assistant',
        text: result.answer,
        sources: result.sources,
        relevant: result.relevant,
        fallback: true,
        time: Date.now(),
      }]);
    } catch {
      setEngineError(true);
    } finally {
      setLoading(false);
    }
  }, [lang, loading]);

  // ─── New Chat (A5) ───────────────────────────────────────────
  const newChat = useCallback(() => {
    // Save current before starting new
    if (messages.length > 0) {
      saveCurrentChat();
    }
    setMessages([]);
    setActiveChatId(null);
  }, [messages, saveCurrentChat]);

  // ─── Clear Chat (legacy) ──────────────────────────────────────
  const clearChat = useCallback(() => {
    setMessages([]);
    setActiveChatId(null);
  }, []);

  // ─── Load a specific chat from history ────────────────────────
  const loadChat = useCallback((chatId) => {
    const chat = chatHistory.find(c => c.id === chatId);
    if (chat) {
      setMessages(chat.messages);
      setActiveChatId(chat.id);
    }
  }, [chatHistory]);

  return {
    messages,
    loading,
    engineReady,
    engineError,
    chatHistory,
    sendMessage,
    clearChat,
    newChat,
    loadChat,
    initEngine,
  };
}
