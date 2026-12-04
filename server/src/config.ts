// -- CONSTANTS

export const serverHost = process.env.HOST ?? "0.0.0.0";
export const serverPort = Number(process.env.PORT ?? "8787");
export const lmStudioBaseUrl = process.env.LM_STUDIO_URL ?? "http://127.0.0.1:1234";
export const defaultModelId =
    process.env.LM_STUDIO_MODEL ?? "gemma4-26b-a4b-uncensored-hauhaucs-balanced";
export const maxUploadBytes = 8 * 1024 * 1024;
export const maxStyleSourceChars = 12000;
export const maxStyleSummaryChars = 1800;
