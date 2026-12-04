// -- IMPORTS

import { maxStyleSummaryChars } from "./config.js";
import { createChatText, type ChatMessage } from "./lmStudioClient.js";

// -- CONSTANTS

const roleplayCuePattern =
    /\b(role\s*-?\s*play|roleplay|\brp\b|personagem|persona|cena|fic[cç][aã]o|narra)/i;

const roleplayFormatLock = [
    "",
    "---",
    "FORMATO OBRIGATÓRIO DA SUA RESPOSTA AGORA:",
    "1) Sem ficha, perfil, personalidade, aparência, backstory ou preâmbulo.",
    "2) Sem frases como 'vou assumir', 'para este roleplay', 'meu nome é'.",
    "3) Entre direto na cena. Separe ação e diálogo assim, com linha em branco:",
    "",
    "*ação ou narração em terceira pessoa*",
    "",
    "Fala da personagem sem aspas e sem travessão",
    "",
    "*outra ação*",
    "",
    "4) Nunca misture ação e diálogo no mesmo bloco.",
    "5) Ações DEVEM ir entre *asteriscos* (obrigatório para a interface).",
    "6) Diálogo em texto puro, sem asteriscos, sem aspas, sem travessão."
].join("\n");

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
        "Se o exemplo for roleplay/ficção: nos itens 3 e 5 prefira o padrão",
        "*ação/narração* em linha própria, depois diálogo puro em linha própria,",
        "sem ficha/perfil misturado à cena.",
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
        "Você é um parceiro de chat local via LM Studio.",
        "Fale em português brasileiro, salvo se o usuário pedir outro idioma.",
        "Seja direto, natural e completo. Não corte a resposta no meio.",
        "Adapte o tom ao pedido. Se houver guia de estilo ativo, imite-o com prioridade máxima.",
        "",
        "Em roleplay:",
        "- Definições (ficha/perfil) ficam fora do chat, salvo pedido explícito de ficha.",
        "- Sem meta ('vou assumir a persona', 'Para este roleplay').",
        "- Ação em *asteriscos* numa linha; diálogo puro na linha seguinte; nunca misturados.",
        "",
        "Exemplo:",
        "*Ela para diante de você e cruza os braços.*",
        "",
        "Você chegou tarde.",
        "",
        "*O olhar dela não pisca.*",
        "",
        "Ajoelhe-se."
    ].join("\n");

    if (stylePackArray.length === 0)
    {
        return base;
    }

    let styleBlocks = stylePackArray.map((pack, index) =>
    {
        return [
            `Guia de estilo ${index + 1} (${pack.fileName}):`,
            pack.styleSummary
        ].join("\n");
    });

    return [
        base,
        "",
        "Guias de estilo ativos — imite-os com fidelidade:",
        ...styleBlocks,
        "",
        "Mesmo com guia de estilo: em roleplay continue separando *ação* e diálogo",
        "e não coloque ficha/perfil no chat."
    ].join("\n");
}

function hasAsteriskActionLine(content: string): boolean
{
    let lineArray = content.split("\n");

    for (let line of lineArray)
    {
        let trimmedLine = line.trim();

        if (
            trimmedLine.length > 2
            && trimmedLine.startsWith("*")
            && trimmedLine.endsWith("*")
            && !trimmedLine.includes("**")
        )
        {
            return true;
        }
    }

    return false;
}

export function conversationLooksLikeRoleplay(messageArray: ChatMessage[]): boolean
{
    let recentMessageArray = messageArray.slice(-8);

    for (let message of recentMessageArray)
    {
        if (roleplayCuePattern.test(message.content))
        {
            return true;
        }

        if (message.role === "assistant" && hasAsteriskActionLine(message.content))
        {
            return true;
        }
    }

    return false;
}

export function applyRoleplayFormatLock(messageArray: ChatMessage[]): ChatMessage[]
{
    if (!conversationLooksLikeRoleplay(messageArray))
    {
        return messageArray;
    }

    let lockedMessageArray = messageArray.map((message) =>
    {
        return {
            role: message.role,
            content: message.content
        };
    });
    let lastUserIndex = -1;

    for (let index = lockedMessageArray.length - 1; index >= 0; index -= 1)
    {
        if (lockedMessageArray[index].role === "user")
        {
            lastUserIndex = index;
            break;
        }
    }

    if (lastUserIndex < 0)
    {
        return lockedMessageArray;
    }

    let lastUserMessage = lockedMessageArray[lastUserIndex];

    if (lastUserMessage.content.includes("FORMATO OBRIGATÓRIO DA SUA RESPOSTA AGORA:"))
    {
        return lockedMessageArray;
    }

    lockedMessageArray[lastUserIndex] = {
        role: "user",
        content: `${lastUserMessage.content}${roleplayFormatLock}`
    };

    return lockedMessageArray;
}
