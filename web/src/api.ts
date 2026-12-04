// -- IMPORTS

import type { ChatMessage, HealthResponse, StylePack } from "./types";

// -- OPERATIONS

export async function fetchHealth(): Promise<HealthResponse>
{
    let response = await fetch("/api/health");

    if (!response.ok)
    {
        throw new Error("Não foi possível falar com o servidor local.");
    }

    return await response.json() as HealthResponse;
}

export async function distillStyleFile(
    file: File,
    modelId: string
): Promise<StylePack>
{
    let formData = new FormData();
    formData.append("file", file);
    formData.append("modelId", modelId);

    let response = await fetch("/api/style/distill", {
        method: "POST",
        body: formData
    });
    let payload = await response.json() as StylePack & { error?: string };

    if (!response.ok)
    {
        throw new Error(payload.error ?? "Falha ao analisar o arquivo de estilo.");
    }

    return payload;
}

export async function streamChat(params: {
    messages: Array<{ role: "user" | "assistant"; content: string }>;
    stylePackArray: StylePack[];
    modelId: string;
    onToken: (token: string) => void;
}): Promise<void>
{
    let response = await fetch("/api/chat", {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            messages: params.messages,
            stylePackArray: params.stylePackArray,
            modelId: params.modelId,
            stream: true,
            temperature: 0.7,
            maxTokens: 2048
        })
    });

    if (!response.ok)
    {
        let payload = await response.json().catch(() => ({ error: "Erro no chat." })) as {
            error?: string;
        };
        throw new Error(payload.error ?? "Erro no chat.");
    }

    if (response.body === null)
    {
        throw new Error("Resposta vazia do servidor.");
    }

    let reader = response.body.getReader();
    let decoder = new TextDecoder();
    let buffer = "";

    while (true)
    {
        let chunk = await reader.read();

        if (chunk.done)
        {
            break;
        }

        buffer += decoder.decode(chunk.value, { stream: true });
        let lineArray = buffer.split("\n");
        buffer = lineArray.pop() ?? "";

        for (let line of lineArray)
        {
            let trimmed = line.trim();

            if (!trimmed.startsWith("data:"))
            {
                continue;
            }

            let data = trimmed.slice(5).trim();

            if (data === "[DONE]")
            {
                return;
            }

            try
            {
                let parsed = JSON.parse(data) as {
                    choices?: Array<{ delta?: { content?: string } }>;
                };
                let token = parsed.choices?.[0]?.delta?.content;

                if (token !== undefined && token !== "")
                {
                    params.onToken(token);
                }
            }
            catch
            {
                // ignore malformed SSE chunks
            }
        }
    }
}

export function createMessageId(): string
{
    return crypto.randomUUID();
}

export function toApiMessages(
    messageArray: ChatMessage[]
): Array<{ role: "user" | "assistant"; content: string }>
{
    return messageArray.map((message) =>
    {
        return {
            role: message.role,
            content: message.content
        };
    });
}
