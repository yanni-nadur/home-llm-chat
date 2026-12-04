// -- TYPES

export type ChatRole = "user" | "assistant";

export type MessageStatus = "thinking" | "streaming" | "done" | "error";

export type ChatMessage = {
    id: string;
    role: ChatRole;
    content: string;
    status?: MessageStatus;
};

export type StylePack = {
    id: string;
    fileName: string;
    createdAt: string;
    sourcePreview: string;
    styleSummary: string;
};

export type HealthResponse = {
    ok: boolean;
    lmStudioBaseUrl: string;
    defaultModelId: string;
    lmStudio: {
        ok: boolean;
        models: string[];
    };
};
