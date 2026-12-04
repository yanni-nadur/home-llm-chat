// -- IMPORTS

import cors from "cors";
import express from "express";
import multer from "multer";
import {
    defaultModelId,
    lmStudioBaseUrl,
    maxUploadBytes,
    serverHost,
    serverPort
} from "./config.js";
import { extractTextFromUpload } from "./fileText.js";
import {
    createChatCompletion,
    pingLmStudio,
    type ChatMessage
} from "./lmStudioClient.js";
import {
    applyRoleplayFormatLock,
    buildSystemPrompt,
    distillStyleFromText,
    type StylePack
} from "./styleService.js";

// -- VARIABLES

let app = express();
let upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: maxUploadBytes
    }
});

// -- STATEMENTS

app.use(cors());
app.use(express.json({ limit: "2mb" }));

app.get("/api/health", async (_request, response) =>
{
    let lmStudio = await pingLmStudio();

    response.json({
        ok: true,
        lmStudioBaseUrl,
        defaultModelId,
        lmStudio
    });
});

app.post("/api/style/distill", upload.single("file"), async (request, response) =>
{
    try
    {
        let file = request.file;

        if (file === undefined)
        {
            response.status(400).json({ error: "Missing file field named 'file'." });
            return;
        }

        let modelId =
            typeof request.body.modelId === "string" && request.body.modelId.trim() !== ""
                ? request.body.modelId.trim()
                : undefined;
        let sourceText = await extractTextFromUpload(
            file.originalname,
            file.mimetype,
            file.buffer
        );
        let stylePack = await distillStyleFromText(
            file.originalname,
            sourceText,
            modelId
        );

        response.json(stylePack);
    }
    catch (error)
    {
        let message = error instanceof Error ? error.message : "Unknown error";
        response.status(500).json({ error: message });
    }
});

app.post("/api/chat", async (request, response) =>
{
    try
    {
        let body = request.body as {
            messages?: ChatMessage[];
            stylePackArray?: StylePack[];
            modelId?: string;
            temperature?: number;
            maxTokens?: number;
            stream?: boolean;
        };

        if (!Array.isArray(body.messages) || body.messages.length === 0)
        {
            response.status(400).json({ error: "messages must be a non-empty array." });
            return;
        }

        let stylePackArray = Array.isArray(body.stylePackArray)
            ? body.stylePackArray
            : [];
        let systemPrompt = buildSystemPrompt(stylePackArray);
        let userMessageArray = applyRoleplayFormatLock(
            body.messages.filter((message) => message.role !== "system")
        );
        let messages: ChatMessage[] = [
            {
                role: "system",
                content: systemPrompt
            },
            ...userMessageArray
        ];
        let wantsStream = body.stream !== false;
        let upstream = await createChatCompletion({
            messages,
            modelId: body.modelId,
            temperature: body.temperature,
            maxTokens: body.maxTokens,
            stream: wantsStream
        });

        if (!upstream.ok)
        {
            let errorText = await upstream.text();
            response.status(upstream.status).json({
                error: `LM Studio error ${upstream.status}: ${errorText}`
            });
            return;
        }

        if (!wantsStream)
        {
            let payload = await upstream.json();
            response.json(payload);
            return;
        }

        response.setHeader("Content-Type", "text/event-stream; charset=utf-8");
        response.setHeader("Cache-Control", "no-cache, no-transform");
        response.setHeader("Connection", "keep-alive");

        if (upstream.body === null)
        {
            response.status(502).json({ error: "LM Studio returned an empty stream." });
            return;
        }

        let reader = upstream.body.getReader();
        let decoder = new TextDecoder();

        while (true)
        {
            let chunk = await reader.read();

            if (chunk.done)
            {
                break;
            }

            response.write(decoder.decode(chunk.value, { stream: true }));
        }

        response.end();
    }
    catch (error)
    {
        let message = error instanceof Error ? error.message : "Unknown error";

        if (!response.headersSent)
        {
            response.status(500).json({ error: message });
            return;
        }

        response.end();
    }
});

app.listen(serverPort, serverHost, () =>
{
    console.log(`home-llm-chat server on http://${serverHost}:${serverPort}`);
    console.log(`LM Studio target: ${lmStudioBaseUrl}`);
    console.log(`Default model: ${defaultModelId}`);
});
