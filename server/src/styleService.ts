// -- IMPORTS

import { maxStyleSummaryChars } from "./config.js";
import { createChatText } from "./lmStudioClient.js";

// -- TYPES

export type StylePack = {
    id: string;
    fileName: string;
    createdAt: string;
    sourcePreview: string;
    styleSummary: string;
};

// -- OPERATIONS

export async function distillStyleFromText(
    fileName: string,
    sourceText: string,
    modelId?: string
): Promise<StylePack>
{
    let prompt = [
        "Analise o texto de exemplo abaixo.",
        "Extraia um guia curto de ESTILO DE ESCRITA para imitar em chats futuros.",
        "Responda em português brasileiro.",
        "Formato obrigatório:",
        "1) Tom e personalidade (2-4 bullets)",
        "2) Vocabulário e ritmo (2-4 bullets)",
        "3) Estrutura típica de mensagem (2-4 bullets)",
        "4) Coisas a evitar (2-4 bullets)",
        "5) 2 mini-exemplos curtos no mesmo estilo",
        "Seja compacto. Sem meta-comentário.",
        "",
        `Arquivo: ${fileName}`,
        "--- EXEMPLO ---",
        sourceText
    ].join("\n");

    let styleSummary = await createChatText({
        modelId,
        temperature: 0.4,
        maxTokens: 700,
        messages: [
            {
                role: "system",
                content:
                    "Você é um editor de estilo. Responda só com o guia pedido."
            },
            {
                role: "user",
                content: prompt
            }
        ]
    });

    if (styleSummary.length > maxStyleSummaryChars)
    {
        styleSummary = styleSummary.slice(0, maxStyleSummaryChars);
    }

    let sourcePreview = sourceText.slice(0, 400);

    return {
        id: crypto.randomUUID(),
        fileName,
        createdAt: new Date().toISOString(),
        sourcePreview,
        styleSummary
    };
}

export function buildSystemPrompt(stylePackArray: StylePack[]): string
{
    let base = [
        "Você é um assistente de chat local.",
        "Responda em português brasileiro, salvo se o usuário pedir outro idioma.",
        "Não invente que está na nuvem: você roda localmente via LM Studio.",
        "Se houver guia de estilo, imite esse estilo com prioridade alta."
    ];

    if (stylePackArray.length === 0)
    {
        return base.join(" ");
    }

    let styleBlocks = stylePackArray.map((pack, index) =>
    {
        return [
            `### Guia de estilo ${index + 1}: ${pack.fileName}`,
            pack.styleSummary
        ].join("\n");
    });

    return [
        ...base,
        "",
        "Guias de estilo ativos (imite-os):",
        ...styleBlocks
    ].join("\n");
}
