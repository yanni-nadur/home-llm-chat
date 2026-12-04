// -- IMPORTS

import { defaultModelId, lmStudioBaseUrl } from "./config.js";

// -- TYPES

export type ChatMessage = {
    role: "system" | "user" | "assistant";
    content: string;
};

export type ChatRequest = {
    messages: ChatMessage[];
    modelId?: string;
    temperature?: number;
    maxTokens?: number;
    stream?: boolean;
};

// -- OPERATIONS

function createLmStudioConnectionError(error: unknown): Error
{
    let detail = error instanceof Error ? error.message : "erro desconhecido";

    if (
        detail === "fetch failed"
        || detail.includes("ECONNREFUSED")
        || detail.includes("ENOTFOUND")
        || detail.includes("network")
    )
    {
        return new Error(
            `LM Studio offline em ${lmStudioBaseUrl}. Abra o app, carregue o modelo e inicie o servidor local.`
        );
    }

    return new Error(`Falha ao falar com o LM Studio: ${detail}`);
}

export async function createChatCompletion(request: ChatRequest): Promise<Response>
{
    let modelId = request.modelId ?? defaultModelId;
    let url = `${lmStudioBaseUrl}/v1/chat/completions`;

    try
    {
        return await fetch(url, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                model: modelId,
                messages: request.messages,
                temperature: request.temperature ?? 0.7,
                max_tokens: request.maxTokens ?? 512,
                stream: request.stream ?? false,
                // Gemma 4 (e similares) gastam o budget em reasoning_content
                // e ignoram o formato; "none" força a resposta em content.
                reasoning_effort: "none"
            })
        });
    }
    catch (error)
    {
        throw createLmStudioConnectionError(error);
    }
}

export async function createChatText(request: ChatRequest): Promise<string>
{
    let response = await createChatCompletion({
        ...request,
        stream: false
    });

    if (!response.ok)
    {
        let errorText = await response.text();
        throw new Error(`Erro do LM Studio ${response.status}: ${errorText}`);
    }

    let payload = await response.json() as {
        choices?: Array<{ message?: { content?: string } }>;
    };
    let content = payload.choices?.[0]?.message?.content;

    if (content === undefined || content.trim() === "")
    {
        throw new Error("LM Studio returned an empty response.");
    }

    return content.trim();
}

export async function pingLmStudio(): Promise<{ ok: boolean; models: string[] }>
{
    try
    {
        let response = await fetch(`${lmStudioBaseUrl}/v1/models`);

        if (!response.ok)
        {
            return {
                ok: false,
                models: []
            };
        }

        let payload = await response.json() as {
            data?: Array<{ id?: string }>;
        };
        let models = (payload.data ?? [])
            .map((item) => item.id ?? "")
            .filter((id) => id !== "");

        return {
            ok: true,
            models
        };
    }
    catch
    {
        return {
            ok: false,
            models: []
        };
    }
}
