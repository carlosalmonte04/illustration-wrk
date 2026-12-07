import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  GetSecretValueCommand,
  SecretsManagerClient,
} from "@aws-sdk/client-secrets-manager";
import {
  CreateContactCommand,
  GetContactCommand,
  SESv2Client,
  SendEmailCommand,
  UpdateContactCommand,
} from "@aws-sdk/client-sesv2";

const ses = new SESv2Client({});
const secretsManager = new SecretsManagerClient({});
const emailPattern = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const bannerImage = readFileSync(new URL("./email-banner.jpg", import.meta.url));
const authorPortrait = readFileSync(new URL("./carlos-almonte-portrait.jpg", import.meta.url));
const allowedRecaptchaHostnames = new Set([
  "carlos-almonte.com",
  "www.carlos-almonte.com",
  "booklostintranslation.com",
  "www.booklostintranslation.com",
  "localhost",
  "127.0.0.1",
]);

function wrapBase64(value) {
  return value.match(/.{1,76}/g).join("\r\n");
}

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

export function buildUnsubscribeUrl(email, token, endpoint = process.env.UNSUBSCRIBE_ENDPOINT) {
  const unsubscribeEndpoint = endpoint ??
    "https://elevjzu8u0.execute-api.us-east-1.amazonaws.com/unsubscribe-email";
  const url = new URL(unsubscribeEndpoint);
  if (url.protocol !== "https:") {
    throw new Error("UNSUBSCRIBE_ENDPOINT must use HTTPS");
  }
  url.searchParams.set("email", email);
  url.searchParams.set("token", token);
  return url.toString();
}

export function isRecaptchaAssessmentValid(assessment) {
  const tokenProperties = assessment?.tokenProperties;
  const hostname = typeof tokenProperties?.hostname === "string"
    ? tokenProperties.hostname.toLowerCase()
    : "";
  return tokenProperties?.valid === true && allowedRecaptchaHostnames.has(hostname);
}

export function isInvalidRecaptchaAssessmentResponse(statusCode, assessment) {
  const errorMessage = assessment?.error?.message;
  return statusCode === 400 &&
    assessment?.error?.status === "INVALID_ARGUMENT" &&
    typeof errorMessage === "string" &&
    /\btoken\b/i.test(errorMessage);
}

export function parseRecaptchaApiKeySecret(secretString) {
  let secret;
  try {
    secret = JSON.parse(secretString);
  } catch {
    throw new Error("The reCAPTCHA API key secret must contain a JSON object");
  }

  const apiKey = secret?.LOST_IN_TRANSLATION_CAPTCHA_KEY;
  if (typeof apiKey !== "string" || !apiKey.trim()) {
    throw new Error("The reCAPTCHA API key secret is missing LOST_IN_TRANSLATION_CAPTCHA_KEY");
  }

  return apiKey.trim();
}

async function getRecaptchaApiKey() {
  const secretArn = process.env.RECAPTCHA_API_KEY_SECRET_ARN;
  if (!secretArn) {
    throw new Error("RECAPTCHA_API_KEY_SECRET_ARN is not configured");
  }

  const secret = await secretsManager.send(new GetSecretValueCommand({ SecretId: secretArn }));
  if (typeof secret.SecretString !== "string" || !secret.SecretString.trim()) {
    throw new Error("The reCAPTCHA API key secret is empty");
  }

  return parseRecaptchaApiKeySecret(secret.SecretString);
}

async function verifyRecaptchaToken(token, userAgent) {
  const projectId = process.env.RECAPTCHA_PROJECT_ID;
  const siteKey = process.env.RECAPTCHA_SITE_KEY;
  if (!projectId || !siteKey) {
    throw new Error("Google reCAPTCHA project settings are not configured");
  }

  const apiKey = await getRecaptchaApiKey();
  const url = new URL(
    `https://recaptchaenterprise.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/assessments`,
  );
  url.searchParams.set("key", apiKey);

  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    signal: AbortSignal.timeout(10_000),
    body: JSON.stringify({
      event: {
        token,
        siteKey,
        userAgent: typeof userAgent === "string" ? userAgent : undefined,
      },
    }),
  });
  const assessment = await response.json();
  if (!response.ok) {
    const errorMessage = assessment?.error?.message;
    console.error("Google reCAPTCHA assessment request failed.", {
      statusCode: response.status,
      errorStatus: assessment?.error?.status,
      errorMessage: typeof errorMessage === "string" ? errorMessage.slice(0, 200) : undefined,
    });
    if (isInvalidRecaptchaAssessmentResponse(response.status, assessment)) {
      return false;
    }
    throw new Error("Google reCAPTCHA assessment request failed");
  }

  const valid = isRecaptchaAssessmentValid(assessment);
  if (!valid) {
    const tokenProperties = assessment?.tokenProperties;
    console.warn("Google reCAPTCHA rejected the assessment.", {
      invalidReason: tokenProperties?.invalidReason,
      hostname: typeof tokenProperties?.hostname === "string"
        ? tokenProperties.hostname.slice(0, 253)
        : undefined,
    });
  }
  return valid;
}

export function buildConfirmationEmail(fromAddress, toAddress, unsubscribeUrl) {
  const relatedBoundary = `----=_LostTranslation_${randomBytes(12).toString("hex")}`;
  const alternativeBoundary = `----=_LostTranslationAlternative_${randomBytes(12).toString("hex")}`;
  const escapedUnsubscribeUrl = unsubscribeUrl
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;");
  const text = [
    "Thank you for subscribing!",
    "We'll send you occasional updates about Lost in Translation.",
    "Written by Carlos D. Almonte",
    `To stop receiving emails, unsubscribe here: ${unsubscribeUrl}`,
  ].join("\n\n");
  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;background:#f7f7f5;font-family:Inter, ui-sans-serif, system-ui, sans-serif;color:#252525">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 12px">
      <tr><td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fff">
          <tr><td style="padding:0">
            <img src="cid:email-banner" width="560" alt="Lost in Translation" style="display:block;width:100%;max-width:560px;height:auto">
          </td></tr>
          <tr><td align="center" style="padding:24px 24px 20px">
            <h1 style="font-size:22px;font-weight:400;margin:0 0 16px">Thank you for subscribing!</h1>
            <p style="font-size:16px;line-height:1.6;margin:0 0 24px">We'll send you occasional updates about Lost in Translation.</p>
          </td></tr>
          <tr><td style="padding:0 24px 24px">
            <table role="presentation" cellspacing="0" cellpadding="0">
              <tr>
                <td width="72" valign="middle" style="padding-right:16px">
                  <img src="cid:author-portrait" width="72" height="72" alt="Portrait of Carlos D. Almonte" style="display:block;width:72px;height:72px;border-radius:50%">
                </td>
                <td valign="middle">
                  <p style="font-size:13px;font-weight:400;color:#68756b;margin:0 0 4px">Written by</p>
                  <p style="font-size:17px;font-weight:400;margin:0">Carlos D. Almonte</p>
                </td>
              </tr>
            </table>
          </td></tr>
          <tr><td align="center" style="padding:0 24px 32px">
            <p style="font-size:13px;color:#68756b;margin:0">To stop receiving emails, <a href="${escapedUnsubscribeUrl}" style="color:#587963">unsubscribe here</a>.</p>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
  const raw = [
    `From: "Lost in Translation" <${fromAddress}>`,
    `To: ${toAddress}`,
    "Subject: Thank you for subscribing!",
    "MIME-Version: 1.0",
    `Content-Type: multipart/related; type="multipart/alternative"; boundary="${relatedBoundary}"`,
    "",
    `--${relatedBoundary}`,
    `Content-Type: multipart/alternative; boundary="${alternativeBoundary}"`,
    "",
    `--${alternativeBoundary}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrapBase64(Buffer.from(text, "utf8").toString("base64")),
    `--${alternativeBoundary}`,
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrapBase64(Buffer.from(html, "utf8").toString("base64")),
    `--${alternativeBoundary}--`,
    `--${relatedBoundary}`,
    'Content-Type: image/jpeg; name="email-banner.jpg"',
    "Content-Transfer-Encoding: base64",
    "Content-ID: <email-banner>",
    'Content-Disposition: inline; filename="email-banner.jpg"',
    "",
    wrapBase64(bannerImage.toString("base64")),
    `--${relatedBoundary}`,
    'Content-Type: image/jpeg; name="carlos-almonte-portrait.jpg"',
    "Content-Transfer-Encoding: base64",
    "Content-ID: <author-portrait>",
    'Content-Disposition: inline; filename="carlos-almonte-portrait.jpg"',
    "",
    wrapBase64(authorPortrait.toString("base64")),
    `--${relatedBoundary}--`,
  ].join("\r\n");

  return Buffer.from(raw, "utf8");
}

function response(statusCode, body) {
  return {
    statusCode,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  };
}

function safeSesErrorMessage(error) {
  if (typeof error?.message !== "string") {
    return undefined;
  }
  return error.message
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .slice(0, 300);
}

function parseBody(event) {
  if (typeof event.body !== "string") {
    return event.body ?? event;
  }
  const body = event.isBase64Encoded
    ? Buffer.from(event.body, "base64").toString("utf8")
    : event.body;
  return JSON.parse(body);
}

function parseContactAttributes(attributesData) {
  if (typeof attributesData !== "string" || !attributesData.trim()) {
    return {};
  }

  const attributes = JSON.parse(attributesData);
  if (!attributes || typeof attributes !== "object" || Array.isArray(attributes)) {
    throw new Error("SES contact attributes must be a JSON object");
  }
  return attributes;
}

function getUnsubscribeTokenHashes(attributes) {
  let savedHashes = attributes.unsubscribeTokenHashes;
  if (typeof savedHashes === "string") {
    try {
      savedHashes = JSON.parse(savedHashes);
    } catch {
      savedHashes = [];
    }
  }
  const hashes = [
    attributes.unsubscribeTokenHash,
    ...(Array.isArray(savedHashes) ? savedHashes : []),
  ];
  return [...new Set(hashes.filter(
    (hash) => typeof hash === "string" && /^[a-f\d]{64}$/i.test(hash),
  ))];
}

function getFeedbackRecipients(notification, eventType) {
  const recipients = eventType === "Bounce"
    ? notification.bounce?.bouncedRecipients ?? notification.bounce?.BouncedRecipients
    : notification.complaint?.complainedRecipients ??
      notification.complaint?.ComplainedRecipients;
  if (!Array.isArray(recipients)) {
    throw new Error(`SES ${eventType} event has no recipient list`);
  }

  const emails = recipients.map((recipient) =>
    normalizeEmail(recipient?.emailAddress ?? recipient?.EmailAddress)
  );
  const validEmails = emails.filter((email) => email !== null);
  if (validEmails.length !== emails.length) {
    console.warn("SES feedback event contained an invalid recipient address.", {
      eventType,
      invalidRecipientCount: emails.length - validEmails.length,
    });
  }
  return validEmails;
}

export function createSesFeedbackHandler({
  sesClient = ses,
  contactListName = process.env.SES_CONTACT_LIST,
} = {}) {
  return async function handleSesFeedback(event) {
    if (!contactListName) {
      throw new Error("SES_CONTACT_LIST is not configured for feedback events");
    }
    if (!Array.isArray(event?.Records)) {
      throw new Error("SES feedback event must contain SNS records");
    }

    for (const record of event.Records) {
      if (
        record?.EventSource !== "aws:sns" &&
        record?.eventSource !== "aws:sns"
      ) {
        throw new Error("SES feedback event contains a non-SNS record");
      }

      let notification;
      try {
        notification = JSON.parse(record.Sns?.Message);
      } catch {
        throw new Error("SES feedback SNS message is not valid JSON");
      }
      if (!notification || typeof notification !== "object") {
        throw new Error("SES feedback SNS message must be a JSON object");
      }

      const eventType = notification.eventType ?? notification.notificationType;
      if (eventType !== "Bounce" && eventType !== "Complaint") {
        console.warn("Ignoring an unsupported SES feedback event.", { eventType });
        continue;
      }
      if (eventType === "Bounce") {
        const bounceType = notification.bounce?.bounceType ??
          notification.bounce?.BounceType;
        if (bounceType !== "Permanent") {
          console.info("Ignoring a non-permanent SES bounce.", {
            bounceType: bounceType ?? "unknown",
          });
          continue;
        }
      }

      const emails = getFeedbackRecipients(notification, eventType);
      for (const email of emails) {
        let contact;
        try {
          contact = await sesClient.send(new GetContactCommand({
            ContactListName: contactListName,
            EmailAddress: email,
          }));
        } catch (error) {
          if (
            error?.name === "NotFoundException" ||
            error?.name === "ResourceNotFoundException"
          ) {
            console.warn("SES feedback recipient is not in the contact list.", {
              eventType,
            });
            continue;
          }
          console.error("SES could not find a feedback recipient contact.", {
            eventType,
            errorName: error?.name,
            statusCode: error?.$metadata?.httpStatusCode,
          });
          throw error;
        }

        if (contact.UnsubscribeAll === true) {
          continue;
        }

        try {
          await sesClient.send(new UpdateContactCommand({
            ContactListName: contactListName,
            EmailAddress: email,
            UnsubscribeAll: true,
            ...(typeof contact.AttributesData === "string"
              ? { AttributesData: contact.AttributesData }
              : {}),
          }));
        } catch (error) {
          console.error("SES could not unsubscribe a feedback recipient.", {
            eventType,
            errorName: error?.name,
            statusCode: error?.$metadata?.httpStatusCode,
          });
          throw error;
        }
      }
    }
  };
}

export function createSignupHandler({
  sesClient = ses,
  verifyRecaptcha = verifyRecaptchaToken,
  contactListName = process.env.SES_CONTACT_LIST,
  fromAddress = process.env.SES_FROM_EMAIL,
  adminAddress = process.env.SES_ADMIN_EMAIL,
  configurationSetName = process.env.SES_CONFIGURATION_SET,
} = {}) {
  return async function handler(event) {
    let body;
    try {
      body = parseBody(event);
    } catch {
      return response(400, { message: "Invalid request body." });
    }

    const email = normalizeEmail(body?.email);
    if (!email) {
      return response(400, { message: "Please enter a valid email address." });
    }

    if (body.action !== "subscribe") {
      return response(400, { message: "Invalid signup action." });
    }

    if (
      typeof body.recaptchaToken !== "string" ||
      !body.recaptchaToken ||
      body.recaptchaToken.length > 8192
    ) {
      return response(400, { message: "Please complete the Google reCAPTCHA check." });
    }

    if (!contactListName || !fromAddress || !adminAddress) {
      console.error("Signup email settings are not configured.");
      return response(503, { message: "Signup is temporarily unavailable." });
    }

    const unsubscribeToken = randomBytes(32).toString("base64url");
    const unsubscribeTokenHash = hashUnsubscribeToken(unsubscribeToken);
    let unsubscribeUrl;
    try {
      unsubscribeUrl = buildUnsubscribeUrl(email, unsubscribeToken);
    } catch (error) {
      console.error("The unsubscribe endpoint is not configured correctly.", {
        errorName: error?.name,
      });
      return response(503, { message: "Signup is temporarily unavailable." });
    }

    let captchaValid;
    try {
      captchaValid = await verifyRecaptcha(
        body.recaptchaToken,
        event.headers?.["user-agent"] ?? event.headers?.["User-Agent"],
      );
    } catch (error) {
      console.error("Google reCAPTCHA verification is unavailable.", {
        errorName: error?.name,
      });
      return response(503, { message: "Google reCAPTCHA is temporarily unavailable. Please try again." });
    }
    if (!captchaValid) {
      return response(400, { message: "Google could not verify the CAPTCHA. Please try again." });
    }

    let sendAdminNotification = true;
    let contactAttributes = {
      unsubscribeTokenHash,
      unsubscribeTokenHashes: JSON.stringify([unsubscribeTokenHash]),
      welcomeEmailSent: "false",
    };
    try {
      await sesClient.send(new CreateContactCommand({
        ContactListName: contactListName,
        EmailAddress: email,
        UnsubscribeAll: false,
        AttributesData: JSON.stringify(contactAttributes),
      }));
    } catch (error) {
      if (error?.name !== "AlreadyExistsException") {
        console.error("SES could not add the signup contact.", {
          errorName: error?.name,
          statusCode: error?.$metadata?.httpStatusCode,
        });
        return response(503, { message: "We couldn't complete your signup. Please try again later." });
      }

      let existingContact;
      try {
        existingContact = await sesClient.send(new GetContactCommand({
          ContactListName: contactListName,
          EmailAddress: email,
        }));
        contactAttributes = parseContactAttributes(existingContact.AttributesData);
      } catch (lookupError) {
        console.error("SES could not check the existing signup contact.", {
          errorName: lookupError?.name,
          statusCode: lookupError?.$metadata?.httpStatusCode,
        });
        return response(503, { message: "We couldn't complete your signup. Please try again later." });
      }

      const welcomeEmailSent = contactAttributes.welcomeEmailSent === true ||
        contactAttributes.welcomeEmailSent === "true";
      if (welcomeEmailSent && existingContact.UnsubscribeAll !== true) {
        return response(200, { message: "You have successfully subscribed." });
      }

      sendAdminNotification = existingContact.UnsubscribeAll === true;
      const unsubscribeTokenHashes = [
        ...getUnsubscribeTokenHashes(contactAttributes),
        unsubscribeTokenHash,
      ].slice(-10);
      contactAttributes = {
        ...contactAttributes,
        unsubscribeTokenHash,
        unsubscribeTokenHashes: JSON.stringify(unsubscribeTokenHashes),
        welcomeEmailSent: "false",
      };
      try {
        await sesClient.send(new UpdateContactCommand({
          ContactListName: contactListName,
          EmailAddress: email,
          UnsubscribeAll: false,
          AttributesData: JSON.stringify(contactAttributes),
        }));
      } catch (updateError) {
        console.error("SES could not prepare the existing signup contact for email delivery.", {
          errorName: updateError?.name,
          statusCode: updateError?.$metadata?.httpStatusCode,
        });
        return response(503, { message: "We couldn't complete your signup. Please try again later." });
      }
    }

    const emailRequests = [{
      type: "reader",
      promise: sesClient.send(new SendEmailCommand({
        FromEmailAddress: fromAddress,
        Destination: { ToAddresses: [email] },
        ReplyToAddresses: [adminAddress],
        Content: { Raw: { Data: buildConfirmationEmail(fromAddress, email, unsubscribeUrl) } },
        ListManagementOptions: { ContactListName: contactListName },
        ...(configurationSetName ? { ConfigurationSetName: configurationSetName } : {}),
      })),
    }];
    if (sendAdminNotification) {
      emailRequests.push({
        type: "admin",
        promise: sesClient.send(new SendEmailCommand({
          FromEmailAddress: fromAddress,
          Destination: { ToAddresses: [adminAddress] },
          Content: {
            Simple: {
              Subject: { Data: "New Lost in Translation signup" },
              Body: { Text: { Data: `New launch-list signup: ${email}` } },
            },
          },
        })),
      });
    }
    const emailResults = await Promise.allSettled(
      emailRequests.map(({ promise }) => promise),
    );
    const readerEmailResult = emailResults[0];
    let contactUpdateError;
    if (readerEmailResult.status === "fulfilled") {
      try {
        await sesClient.send(new UpdateContactCommand({
          ContactListName: contactListName,
          EmailAddress: email,
          AttributesData: JSON.stringify({
            ...contactAttributes,
            welcomeEmailSent: "true",
          }),
        }));
      } catch (error) {
        contactUpdateError = error;
        console.error("SES could not record the welcome email delivery status.", {
          errorName: error?.name,
          statusCode: error?.$metadata?.httpStatusCode,
        });
      }
    }

    const failures = emailResults.flatMap((result, index) =>
      result.status === "rejected"
        ? [{ type: emailRequests[index].type, error: result.reason }]
        : []
    );
    if (contactUpdateError) {
      failures.push({ type: "welcome-status", error: contactUpdateError });
    }
    if (failures.length > 0) {
      console.error("Signup email delivery was incomplete.", {
        failures: failures.map(({ type, error }) => ({
          type,
          errorName: error?.name,
          statusCode: error?.$metadata?.httpStatusCode,
          requestId: error?.$metadata?.requestId,
          message: safeSesErrorMessage(error),
        })),
      });
      return response(202, {
        message: "You have successfully subscribed.",
        warning: "Your signup is saved, but one or more emails could not be sent yet.",
      });
    }

    return response(200, { message: "You have successfully subscribed." });
  };
}

const signupHandler = createSignupHandler();
const sesFeedbackHandler = createSesFeedbackHandler();

export async function handler(event) {
  return Array.isArray(event?.Records)
    ? sesFeedbackHandler(event)
    : signupHandler(event);
}
