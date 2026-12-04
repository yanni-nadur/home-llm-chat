// -- IMPORTS

import { marked } from "marked";

// -- CONSTANTS

marked.setOptions({
    gfm: true,
    breaks: true
});

// -- FUNCTIONS

function sanitizeHtml(html: string): string
{
    return html
        .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
        .replace(/\son\w+\s*=\s*(['"]).*?\1/gi, "")
        .replace(/\son\w+\s*=\s*[^\s>]+/gi, "")
        .replace(/javascript:/gi, "");
}

function classifyRoleplayParagraphs(html: string): string
{
    let hasActionParagraph = /<p(\s[^>]*)?>\s*<em>[\s\S]*?<\/em>\s*<\/p>/i.test(
        html
    );

    if (!hasActionParagraph)
    {
        return html;
    }

    return html.replace(/<p(\s[^>]*)?>[\s\S]*?<\/p>/gi, (paragraphHtml) =>
    {
        let innerHtml = paragraphHtml
            .replace(/^<p(\s[^>]*)?>/i, "")
            .replace(/<\/p>$/i, "")
            .trim();
        let className = /^<em>[\s\S]*<\/em>$/i.test(innerHtml)
            ? "rp-action"
            : "rp-dialogue";

        if (/\bclass\s*=/.test(paragraphHtml))
        {
            return paragraphHtml.replace(
                /class\s*=\s*(['"])(.*?)\1/i,
                (_match, quote, existingClassName) =>
                {
                    return `class=${quote}${existingClassName} ${className}${quote}`;
                }
            );
        }

        return paragraphHtml.replace(/^<p/i, `<p class="${className}"`);
    });
}

export function MarkdownContent(props: {
    content: string;
    streaming?: boolean;
})
{
    if (props.content.trim() === "")
    {
        return null;
    }

    let html = marked.parse(props.content, {
        async: false
    }) as string;
    html = classifyRoleplayParagraphs(html);
    html = sanitizeHtml(html);

    return (
        <div
            className={`markdown ${props.streaming ? "streaming" : ""}`}
            dangerouslySetInnerHTML={{ __html: html }}
        />
    );
}
