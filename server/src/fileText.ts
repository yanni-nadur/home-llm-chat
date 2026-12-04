// -- IMPORTS

import mammoth from "mammoth";
import pdfParse from "pdf-parse";
import { maxStyleSourceChars } from "./config.js";

// -- OPERATIONS

export async function extractTextFromUpload(
    fileName: string,
    mimeType: string,
    buffer: Buffer
): Promise<string>
{
    let lowerName = fileName.toLowerCase();
    let text = "";

    if (
        mimeType.startsWith("text/")
        || lowerName.endsWith(".txt")
        || lowerName.endsWith(".md")
        || lowerName.endsWith(".json")
        || lowerName.endsWith(".csv")
    )
    {
        text = buffer.toString("utf8");
    }
    else if (lowerName.endsWith(".docx") || mimeType.includes("wordprocessingml"))
    {
        let result = await mammoth.extractRawText({ buffer });
        text = result.value;
    }
    else if (lowerName.endsWith(".pdf") || mimeType === "application/pdf")
    {
        let result = await pdfParse(buffer);
        text = result.text;
    }
    else
    {
        throw new Error(
            "Unsupported file type. Use .txt, .md, .json, .csv, .docx or .pdf."
        );
    }

    text = text.replace(/\r\n/g, "\n").trim();

    if (text === "")
    {
        throw new Error("No readable text was found in the uploaded file.");
    }

    if (text.length > maxStyleSourceChars)
    {
        text = text.slice(0, maxStyleSourceChars);
    }

    return text;
}
