import { useEffect, useState, useCallback } from "react";
import Sidebar from "./components/Sidebar";
import ChatInterface from "./components/ChatInterface";
import "./App.css";

function App() {
  const [dark, setDark] = useState(false);
  const [conversations, setConversations] = useState([]);
  const [currentConversationId, setCurrentConversationId] = useState(null);
  const [currentConversation, setCurrentConversation] = useState(null);
  const [isLoading, setIsLoading] = useState(false);

  const initTheme = useCallback(() => {
    const saved = localStorage.getItem("theme");
    const isDark = saved === "dark";
    document.documentElement.classList.toggle("dark", isDark);
    setDark(isDark);
  }, []);

  useEffect(() => {
    initTheme();
  }, [initTheme]);

  function toggleTheme() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("theme", next ? "dark" : "light");
  }

  const loadConversations = useCallback(async () => {
    try {
      const res = await fetch("/api/conversations");
      if (!res.ok) throw new Error(`Failed to load conversations: ${res.status}`);
      const data = await res.json();
      setConversations(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error(err);
      setConversations([]);
    }
  }, []);

  const loadConversationById = useCallback(async (id) => {
    if (!id) return;
    try {
      const res = await fetch(`/api/conversations/${id}`);
      if (!res.ok) throw new Error(`Failed to load conversation: ${res.status}`);
      const data = await res.json();
      setCurrentConversationId(id);
      setCurrentConversation(data);
    } catch (err) {
      console.error(err);
      setCurrentConversationId(null);
      setCurrentConversation(null);
    }
  }, []);

  const createConversation = useCallback(async () => {
    try {
      const res = await fetch("/api/conversations", { method: "POST" });
      if (!res.ok) throw new Error(`Failed to create conversation: ${res.status}`);
      const convo = await res.json();
      await loadConversations();
      const newId = convo?.id || convo?.conversation_id;
      if (newId) {
        await loadConversationById(newId);
      }
    } catch (err) {
      console.error(err);
    }
  }, [loadConversations, loadConversationById]);

  const sendMessage = useCallback(async (content) => {
    if (!currentConversationId || isLoading) return;

    setIsLoading(true);

    // Optimistically add the user message and a placeholder assistant message
    setCurrentConversation((prev) => ({
      ...prev,
      messages: [
        ...(prev?.messages || []),
        { role: "user", content },
        { role: "assistant", stage1: null, stage2: null, stage3: null, metadata: null, loading: { stage1: true } },
      ],
    }));

    try {
      const res = await fetch(`/api/conversations/${currentConversationId}/message/stream`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content }),
      });

      if (!res.ok) throw new Error(`Failed to send message: ${res.status}`);

      const reader = res.body.getReader();
      const decoder = new TextDecoder();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value);
        const lines = chunk.split("\n");

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          let event;
          try {
            event = JSON.parse(line.slice(6));
          } catch {
            continue;
          }

          setCurrentConversation((prev) => {
            const msgs = [...(prev?.messages || [])];
            const last = { ...msgs[msgs.length - 1] };

            if (event.type === "stage1_complete") {
              last.stage1 = event.stage1;
              last.loading = { stage2: true };
            } else if (event.type === "stage2_complete") {
              last.stage2 = event.stage2;
              last.metadata = {
                label_to_model: event.label_to_model,
                aggregate_rankings: event.aggregate_rankings,
              };
              last.loading = { stage3: true };
            } else if (event.type === "stage3_complete") {
              last.stage3 = event.stage3;
              last.loading = null;
            } else if (event.type === "title_complete") {
              // Title generated — update sidebar
              loadConversations();
            } else if (event.type === "error") {
              last.loading = null;
              last.error = event.message || "An error occurred";
            }

            msgs[msgs.length - 1] = last;
            return { ...prev, messages: msgs };
          });
        }
      }
    } catch (err) {
      console.error(err);
      setCurrentConversation((prev) => {
        const msgs = [...(prev?.messages || [])];
        const last = { ...msgs[msgs.length - 1] };
        last.loading = null;
        last.error = err.message;
        msgs[msgs.length - 1] = last;
        return { ...prev, messages: msgs };
      });
    } finally {
      setIsLoading(false);
      loadConversations();
    }
  }, [currentConversationId, isLoading, loadConversations]);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    if (currentConversationId) return;
    if (!conversations || conversations.length === 0) return;
    const first = conversations[0];
    const firstId = first?.id || first?.conversation_id;
    if (firstId) loadConversationById(firstId);
  }, [conversations, currentConversationId, loadConversationById]);

  return (
    <div className="app">
      <header className="app-header">
        <div className="app-header-left">
          <h1 className="app-title">High Counsel</h1>
        </div>
        <div className="app-header-right">
          <button type="button" className="theme-toggle" onClick={toggleTheme}>
            {dark ? "Light mode" : "Dark mode"}
          </button>
        </div>
      </header>

      <div className="app-body">
        <Sidebar
          conversations={conversations}
          currentConversationId={currentConversationId}
          onSelectConversation={loadConversationById}
          onNewConversation={createConversation}
        />

        <ChatInterface
          conversation={currentConversation}
          onSendMessage={sendMessage}
          isLoading={isLoading}
          onNewConversation={createConversation}
        />
      </div>
    </div>
  );
}

export default App;
