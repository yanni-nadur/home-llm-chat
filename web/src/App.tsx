// -- IMPORTS

import {
    useEffect,
    useRef,
    useState,
    type FormEvent,
    type KeyboardEvent
} from "react";
import {
    createMessageId,
    distillStyleFile,
    fetchHealth,
    streamChat,
    toApiMessages
} from "./api";
import { MarkdownContent } from "./MarkdownContent";
import type { ChatMessage, StylePack } from "./types";

// -- CONSTANTS

const defaultModelId = "gemma4-26b-a4b-uncensored-hauhaucs-balanced";
const styleStorageKey = "home-llm-chat.stylePackArray";
const modelStorageKey = "home-llm-chat.modelId";

// -- FUNCTIONS

function loadStylePackArray(): StylePack[]
{
    try
    {
        let raw = localStorage.getItem(styleStorageKey);

        if (raw === null)
        {
            return [];
        }

        let parsed = JSON.parse(raw) as StylePack[];
        return Array.isArray(parsed) ? parsed : [];
    }
    catch
    {
        return [];
    }
}

function loadModelId(): string
{
    return localStorage.getItem(modelStorageKey) ?? defaultModelId;
}

function getStatusLabel(message: ChatMessage): string | null
{
    if (message.role !== "assistant")
    {
        return null;
    }

    if (message.status === "thinking")
    {
        return "Pensando";
    }

    if (message.status === "streaming")
    {
        return "Gerando";
    }

    return null;
}

// -- STATEMENTS

export default function App()
{
    let [messageArray, setMessageArray] = useState<ChatMessage[]>([]);
    let [stylePackArray, setStylePackArray] = useState<StylePack[]>(loadStylePackArray);
    let [modelId, setModelId] = useState(loadModelId);
    let [availableModelArray, setAvailableModelArray] = useState<string[]>([]);
    let [draft, setDraft] = useState("");
    let [busy, setBusy] = useState(false);
    let [online, setOnline] = useState(false);
    let [errorText, setErrorText] = useState("");
    let [styleOpen, setStyleOpen] = useState(false);
    let messagesEndRef = useRef<HTMLDivElement | null>(null);
    let fileInputRef = useRef<HTMLInputElement | null>(null);

    useEffect(() =>
    {
        let cancelled = false;

        async function refreshHealth()
        {
            try
            {
                let health = await fetchHealth();

                if (cancelled)
                {
                    return;
                }

                setOnline(health.lmStudio.ok);
                setAvailableModelArray(health.lmStudio.models);

                if (
                    health.lmStudio.models.length > 0
                    && !health.lmStudio.models.includes(modelId)
                )
                {
                    setModelId(health.lmStudio.models[0]);
                }
            }
            catch
            {
                if (!cancelled)
                {
                    setOnline(false);
                }
            }
        }

        refreshHealth();
        let timer = window.setInterval(refreshHealth, 8000);

        return () =>
        {
            cancelled = true;
            window.clearInterval(timer);
        };
    }, [modelId]);

    useEffect(() =>
    {
        localStorage.setItem(styleStorageKey, JSON.stringify(stylePackArray));
    }, [stylePackArray]);

    useEffect(() =>
    {
        localStorage.setItem(modelStorageKey, modelId);
    }, [modelId]);

    useEffect(() =>
    {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [messageArray, busy]);

    async function sendMessage()
    {
        let content = draft.trim();

        if (content === "" || busy)
        {
            return;
        }

        if (!online)
        {
            setErrorText(
                "LM Studio offline. Abra o app, carregue o modelo e inicie o servidor local."
            );
            return;
        }

        let userMessage: ChatMessage = {
            id: createMessageId(),
            role: "user",
            content
        };
        let assistantId = createMessageId();
        let history = [...messageArray, userMessage];

        setDraft("");
        setErrorText("");
        setBusy(true);
        setMessageArray([
            ...history,
            {
                id: assistantId,
                role: "assistant",
                content: "",
                status: "thinking"
            }
        ]);

        try
        {
            await streamChat({
                messages: toApiMessages(history),
                stylePackArray,
                modelId,
                onToken: (token) =>
                {
                    setMessageArray((current) =>
                    {
                        return current.map((message) =>
                        {
                            if (message.id !== assistantId)
                            {
                                return message;
                            }

                            return {
                                ...message,
                                content: message.content + token,
                                status: "streaming"
                            };
                        });
                    });
                }
            });

            setMessageArray((current) =>
            {
                return current.map((message) =>
                {
                    if (message.id !== assistantId)
                    {
                        return message;
                    }

                    return {
                        ...message,
                        status: "done"
                    };
                });
            });
        }
        catch (error)
        {
            let message = error instanceof Error ? error.message : "Falha no chat.";

            if (message === "fetch failed")
            {
                message =
                    "LM Studio offline. Abra o app, carregue o modelo e inicie o servidor local.";
            }

            setErrorText(message);
            setMessageArray((current) =>
            {
                return current.map((item) =>
                {
                    if (item.id !== assistantId)
                    {
                        return item;
                    }

                    if (item.content === "")
                    {
                        return {
                            ...item,
                            content: "Não foi possível gerar a resposta.",
                            status: "error"
                        };
                    }

                    return {
                        ...item,
                        status: "error"
                    };
                });
            });
        }
        finally
        {
            setBusy(false);
        }
    }

    function handleSend(event: FormEvent)
    {
        event.preventDefault();
        void sendMessage();
    }

    function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>)
    {
        if (event.key !== "Enter" || event.shiftKey)
        {
            return;
        }

        event.preventDefault();
        void sendMessage();
    }

    async function handleFileChange(fileList: FileList | null)
    {
        if (fileList === null || fileList.length === 0 || busy)
        {
            return;
        }

        let file = fileList[0];
        setBusy(true);
        setErrorText("");

        try
        {
            let stylePack = await distillStyleFile(file, modelId);
            setStylePackArray((current) => [stylePack, ...current]);
            setStyleOpen(true);
        }
        catch (error)
        {
            let message = error instanceof Error
                ? error.message
                : "Falha ao processar o arquivo.";
            setErrorText(message);
        }
        finally
        {
            setBusy(false);

            if (fileInputRef.current !== null)
            {
                fileInputRef.current.value = "";
            }
        }
    }

    function removeStylePack(id: string)
    {
        setStylePackArray((current) => current.filter((pack) => pack.id !== id));
    }

    function clearChat()
    {
        setMessageArray([]);
        setErrorText("");
    }

    return (
        <div className="app">
            <header className="topbar">
                <div className="brand">
                    <h1>Home LLM Chat</h1>
                    <p>Chat local na Wi‑Fi de casa, com estilo por arquivo</p>
                </div>
                <div className="status">
                    <span className={`dot ${online ? "ok" : ""}`} />
                    {online ? "LM Studio online" : "LM Studio offline"}
                    <button
                        type="button"
                        className="panel-toggle"
                        onClick={() => setStyleOpen((value) => !value)}
                    >
                        Estilo
                    </button>
                </div>
            </header>

            <div className="layout">
                <section className="chat-shell">
                    <div className="messages">
                        {messageArray.length === 0 ? (
                            <div className="empty">
                                <h2>Comece uma conversa</h2>
                                <p>
                                    Envie um arquivo de exemplo no painel Estilo para a IA
                                    aprender o jeito de escrever, depois converse normalmente.
                                </p>
                            </div>
                        ) : null}

                        {messageArray.map((message) =>
                        {
                            let statusLabel = getStatusLabel(message);
                            let isThinking = message.status === "thinking";
                            let isStreaming = message.status === "streaming";
                            let isDone = message.status === "done";
                            let isError = message.status === "error";

                            return (
                                <div
                                    key={message.id}
                                    className={[
                                        "bubble",
                                        message.role,
                                        message.status ?? ""
                                    ].filter(Boolean).join(" ")}
                                >
                                    {statusLabel !== null ? (
                                        <div className={`bubble-status ${message.status}`}>
                                            <span className="status-mark" aria-hidden="true" />
                                            <span>{statusLabel}</span>
                                            <span className="thinking-dots" aria-hidden="true">
                                                <i />
                                                <i />
                                                <i />
                                            </span>
                                        </div>
                                    ) : null}

                                    {isThinking ? (
                                        <p className="thinking-copy">Preparando a resposta…</p>
                                    ) : null}

                                    {message.role === "assistant" ? (
                                        <MarkdownContent
                                            content={message.content}
                                            streaming={isStreaming}
                                        />
                                    ) : (
                                        <div className="plain-text">{message.content}</div>
                                    )}

                                    {isStreaming ? (
                                        <span className="stream-caret" aria-hidden="true" />
                                    ) : null}

                                    {isDone ? (
                                        <div className="bubble-footer done">Resposta pronta</div>
                                    ) : null}

                                    {isError ? (
                                        <div className="bubble-footer error">Falha na geração</div>
                                    ) : null}
                                </div>
                            );
                        })}
                        <div ref={messagesEndRef} />
                    </div>

                    {errorText !== "" ? <p className="error">{errorText}</p> : null}

                    <form className="composer" onSubmit={handleSend}>
                        <textarea
                            value={draft}
                            onChange={(event) => setDraft(event.target.value)}
                            onKeyDown={handleComposerKeyDown}
                            placeholder="Escreva sua mensagem…"
                            disabled={busy}
                            rows={2}
                        />
                        <button
                            className="send-button"
                            type="submit"
                            disabled={busy || draft.trim() === ""}
                        >
                            {busy ? "…" : "Enviar"}
                        </button>
                        <p className="composer-hint">Enter envia · Shift+Enter quebra linha</p>
                    </form>
                </section>

                <aside className={`style-shell ${styleOpen ? "open" : ""}`}>
                    <h2>Estilo e modelo</h2>
                    <p className="hint">
                        Aceita .txt, .md, .json, .csv, .docx e .pdf. O servidor resume o
                        estilo para caber no contexto local.
                    </p>

                    <div className="controls">
                        <label>
                            Modelo
                            <select
                                value={modelId}
                                onChange={(event) => setModelId(event.target.value)}
                                disabled={busy}
                            >
                                {[modelId, ...availableModelArray]
                                    .filter((value, index, array) =>
                                    {
                                        return array.indexOf(value) === index;
                                    })
                                    .map((id) => (
                                        <option key={id} value={id}>
                                            {id}
                                        </option>
                                    ))}
                            </select>
                        </label>

                        <div className="row">
                            <label className="file-button">
                                {busy ? "Processando…" : "Adicionar arquivo"}
                                <input
                                    ref={fileInputRef}
                                    type="file"
                                    accept=".txt,.md,.json,.csv,.docx,.pdf,text/plain"
                                    disabled={busy}
                                    onChange={(event) =>
                                    {
                                        handleFileChange(event.target.files);
                                    }}
                                />
                            </label>
                            <button
                                type="button"
                                className="ghost-button"
                                onClick={clearChat}
                                disabled={busy}
                            >
                                Limpar chat
                            </button>
                        </div>
                    </div>

                    {stylePackArray.length === 0 ? (
                        <p className="hint">Nenhum guia de estilo ainda.</p>
                    ) : null}

                    {stylePackArray.map((pack) => (
                        <details key={pack.id} className="style-card">
                            <summary>
                                <span className="style-card-title">{pack.fileName}</span>
                                <button
                                    type="button"
                                    className="ghost-button"
                                    onClick={(event) =>
                                    {
                                        event.preventDefault();
                                        removeStylePack(pack.id);
                                    }}
                                    disabled={busy}
                                >
                                    Remover
                                </button>
                            </summary>
                            <pre>{pack.styleSummary}</pre>
                        </details>
                    ))}
                </aside>
            </div>
        </div>
    );
}
