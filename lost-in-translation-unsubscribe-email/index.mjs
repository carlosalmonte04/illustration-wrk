import { createHash, timingSafeEqual } from "node:crypto";
import {
    GetContactCommand,
    SESv2Client,
    UpdateContactCommand,
    SendEmailCommand
} from "@aws-sdk/client-sesv2";

const ses = new SESv2Client({});
const emailPattern = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

export function normalizeEmail(value) {
    if (typeof value !== "string") {
        return null;
    }

    const email = value.trim().toLowerCase();
    return email.length <= 255 && emailPattern.test(email) ? email : null;
}

export function hashUnsubscribeToken(token) {
    return createHash("sha256").update(token).digest("hex");
}

export function isUnsubscribeTokenValid(token, attributesData) {
    if (typeof token !== "string" || !tokenPattern.test(token)) {
        return false;
    }

    let attributes;
    try {
        attributes = JSON.parse(attributesData ?? "{}");
    } catch {
        return false;
    }

    const actualHash = Buffer.from(hashUnsubscribeToken(token), "hex");
    let savedHashes = attributes?.unsubscribeTokenHashes;
    if (typeof savedHashes === "string") {
        try {
            savedHashes = JSON.parse(savedHashes);
        } catch {
            savedHashes = [];
        }
    }
    const expectedHashes = [
        attributes?.unsubscribeTokenHash,
        ...(Array.isArray(savedHashes) ? savedHashes : []),
    ].filter((hash) => typeof hash === "string" && /^[a-f\d]{64}$/i.test(hash));

    return expectedHashes.some((hash) =>
        timingSafeEqual(actualHash, Buffer.from(hash, "hex"))
    );
}

function htmlResponse(statusCode, title, message) {
    return {
        statusCode,
        headers: {
            "cache-control": "no-store",
            "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
            "content-type": "text/html; charset=utf-8",
            "referrer-policy": "no-referrer",
            "x-content-type-options": "nosniff",
        },
        body: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${title} — Lost in Translation</title>
    <style>
      :root { color-scheme: light; font-family: system-ui, sans-serif; color: #403e3e; background: #c0dcec; }
      body { min-height: 100vh; margin: 0; display: grid; place-items: center; padding: 24px; box-sizing: border-box; }
      main { width: min(100%, 520px); padding: 40px 32px; border-radius: 8px; background: #fff; text-align: center; box-sizing: border-box; }
      h1 { margin: 0 0 16px; font-size: clamp(1.75rem, 6vw, 2.25rem); font-weight: 400; }
      p { margin: 0; font-size: 1rem; line-height: 1.6; }
    </style>
  </head>
  <body>
    <main>
      <h1>${title}</h1>
      <p>${message}</p>
    </main>
  </body>
</html>`,
    };
}

function isNotFoundError(error) {
    return error?.name === "NotFoundException" || error?.name === "ResourceNotFoundException";
}

export function createUnsubscribeHandler({
    sesClient = ses,
    contactListName = process.env.SES_CONTACT_LIST,
} = {}) {
    return async function handler(event) {
        const method = event.requestContext?.http?.method ?? event.httpMethod ?? "GET";
        if (method !== "GET") {
            return htmlResponse(
                405,
                "Unsubscribe link unavailable",
                "Please open the unsubscribe link from your email.",
            );
        }

        const email = normalizeEmail(event.queryStringParameters?.email);
        const token = event.queryStringParameters?.token;
        if (!email || typeof token !== "string" || !tokenPattern.test(token)) {
            return htmlResponse(
                400,
                "Unsubscribe link invalid",
                "This unsubscribe link is invalid. No changes were made.",
            );
        }
        if (!contactListName) {
            console.error("SES contact list is not configured for unsubscribe requests.");
            return htmlResponse(
                503,
                "Unsubscribe temporarily unavailable",
                "We couldn't complete your unsubscribe right now. Please try again later.",
            );
        }

        try {
            const contact = await sesClient.send(new GetContactCommand({
                ContactListName: contactListName,
                EmailAddress: email,
            }));
            if (!isUnsubscribeTokenValid(token, contact.AttributesData)) {
                return htmlResponse(
                    400,
                    "Unsubscribe link invalid",
                    "This unsubscribe link is invalid. No changes were made.",
                );
            }

            if (contact.UnsubscribeAll === true) {
                return htmlResponse(
                    200,
                    "You're unsubscribed",
                    "This email address is already unsubscribed from Lost in Translation updates.",
                );
            }

            await sesClient.send(new UpdateContactCommand({
                ContactListName: contactListName,
                EmailAddress: email,
                UnsubscribeAll: true,
            }));
            await sesClient.send(new SendEmailCommand({
                FromEmailAddress: process.env.SES_FROM_EMAIL,
                Destination: { ToAddresses: [process.env.SES_ADMIN_EMAIL] },
                Content: {
                    Simple: {
                        Subject: { Data: "New Lost in Translation Unsubscribe" },
                        Body: { Text: { Data: `New launch-list unsubscribe: ${email}` } },
                    },
                },
            }))
            return htmlResponse(
                200,
                "You're unsubscribed",
                "You have been successfully unsubscribed from Lost in Translation updates.",
            );
        } catch (error) {
            if (isNotFoundError(error)) {
                return htmlResponse(
                    400,
                    "Unsubscribe link invalid",
                    "This unsubscribe link is invalid. No changes were made.",
                );
            }
            console.error("SES could not process an unsubscribe request.", {
                errorName: error?.name,
                statusCode: error?.$metadata?.httpStatusCode,
            });
            return htmlResponse(
                503,
                "Unsubscribe temporarily unavailable",
                "We couldn't complete your unsubscribe right now. Please try again later.",
            );
        }
    };
}

export const handler = createUnsubscribeHandler();
