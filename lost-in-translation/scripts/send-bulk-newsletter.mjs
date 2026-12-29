import { createHash, randomBytes } from "node:crypto";
import { readFileSync, appendFileSync, existsSync } from "node:fs";

import {
  SESv2Client,
  ListContactsCommand,
  GetContactCommand,
  UpdateContactCommand,
  SendBulkEmailCommand,
} from "@aws-sdk/client-sesv2";
import { fromIni } from "@aws-sdk/credential-providers";


const ses = new SESv2Client({
  credentials: fromIni({
    profile: "admin",
  }),
});

const CONTACT_LIST = process.env.SES_CONTACT_LIST || "LostInTranslation";

const FROM_EMAIL = "Lost in Translation <no-reply@mail.booklostintranslation.com>";

const CONFIGURATION_SET = process.env.SES_CONFIGURATION_SET;

const UNSUBSCRIBE_ENDPOINT = process.env.UNSUBSCRIBE_ENDPOINT;

const HTML_FILE = process.env.HTML_FILE || "./assets/excerpts_1/index.html";

const SUBJECT =
  process.env.EMAIL_SUBJECT ||
  "(Revised) Lost in Translation: An Early Look at Chapter 3";

const CAMPAIGN_ID =
  process.env.CAMPAIGN_ID || "chapter-3-excerpt";

const DRY_RUN = process.env.DRY_RUN !== "false";

const BATCH_SIZE = 50;

const BATCH_DELAY_MS = Number(
  process.env.BATCH_DELAY_MS || 2000
);

const SEND_LOG = `./emails-sent-track/${CAMPAIGN_ID}-sent.jsonl`;

const emailPattern = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// --------------------------------------------------
// Utilities
// --------------------------------------------------

function normalizeEmail(value) {
  if (typeof value !== "string") {
    return null;
  }

  const email = value.trim().toLowerCase();

  return email.length <= 255 && emailPattern.test(email)
    ? email
    : null;
}

function hashUnsubscribeToken(token) {
  return createHash("sha256")
    .update(token)
    .digest("hex");
}

function buildUnsubscribeUrl(email, token) {
  if (!UNSUBSCRIBE_ENDPOINT) {
    throw new Error("UNSUBSCRIBE_ENDPOINT is required");
  }

  const url = new URL(UNSUBSCRIBE_ENDPOINT);

  if (url.protocol !== "https:") {
    throw new Error("UNSUBSCRIBE_ENDPOINT must use HTTPS");
  }

  url.searchParams.set("email", email);
  url.searchParams.set("token", token);

  return url.toString();
}

function parseContactAttributes(attributesData) {
  if (!attributesData) {
    return {};
  }

  const attributes = JSON.parse(attributesData);

  if (
    !attributes ||
    typeof attributes !== "object" ||
    Array.isArray(attributes)
  ) {
    throw new Error("Invalid contact attributes");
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

  return [...new Set(
    hashes.filter(
      (hash) =>
        typeof hash === "string" &&
        /^[a-f\d]{64}$/i.test(hash)
    )
  )];
}

function sleep(milliseconds) {
  return new Promise((resolve) =>
    setTimeout(resolve, milliseconds)
  );
}

function chunkArray(items, chunkSize) {
  const chunks = [];

  for (let index = 0; index < items.length; index += chunkSize) {
    chunks.push(items.slice(index, index + chunkSize));
  }

  return chunks;
}

// --------------------------------------------------
// Load contacts
// --------------------------------------------------

async function listAllContacts() {
  const contacts = [];

  let nextToken;

  do {
    const result = await ses.send(
      new ListContactsCommand({
        ContactListName: CONTACT_LIST,
        PageSize: 100,
        ...(nextToken ? { NextToken: nextToken } : {}),
      })
    );

    contacts.push(...(result.Contacts || []));

    nextToken = result.NextToken;

  } while (nextToken);

  return contacts;
}

// --------------------------------------------------
// Send log
// --------------------------------------------------

function loadPreviouslySent() {
  const sent = new Set();

  if (!existsSync(SEND_LOG)) {
    return sent;
  }

  const lines = readFileSync(SEND_LOG, "utf8")
    .split("\n")
    .filter(Boolean);

  for (const line of lines) {
    try {
      const record = JSON.parse(line);

      if (record.status === "sent") {
        sent.add(record.email);
      }
    } catch {
      console.warn("Ignoring malformed send-log entry");
    }
  }

  return sent;
}

function recordSent(email, messageId) {
  appendFileSync(
    SEND_LOG,
    JSON.stringify({
      campaignId: CAMPAIGN_ID,
      email,
      messageId,
      status: "sent",
      timestamp: new Date().toISOString(),
    }) + "\n"
  );
}

// --------------------------------------------------
// Prepare personalized unsubscribe links
// --------------------------------------------------

async function prepareContact(contact) {
  const email = normalizeEmail(contact.EmailAddress);

  if (!email) {
    return null;
  }

  const currentContact = await ses.send(
    new GetContactCommand({
      ContactListName: CONTACT_LIST,
      EmailAddress: email,
    })
  );

  if (currentContact.UnsubscribeAll !== false) {
    return null;
  }

  const attributes = parseContactAttributes(
    currentContact.AttributesData
  );

  const unsubscribeToken = randomBytes(32).toString("base64url");

  const unsubscribeTokenHash =
    hashUnsubscribeToken(unsubscribeToken);

  const existingHashes =
    getUnsubscribeTokenHashes(attributes);

  const updatedHashes = [
    ...existingHashes,
    unsubscribeTokenHash,
  ].slice(-10);

  const updatedAttributes = {
    ...attributes,
    unsubscribeTokenHash,
    unsubscribeTokenHashes: JSON.stringify(updatedHashes),
  };

  const unsubscribeUrl = buildUnsubscribeUrl(
    email,
    unsubscribeToken
  );

  await ses.send(
    new UpdateContactCommand({
      ContactListName: CONTACT_LIST,
      EmailAddress: email,
      UnsubscribeAll: false,
      AttributesData: JSON.stringify(updatedAttributes),
    })
  );

  return {
    email,
    unsubscribeUrl,
  };
}

// --------------------------------------------------
// Send bulk email
// --------------------------------------------------

async function sendBulkNewsletter(recipients, htmlTemplate) {
  const bulkEmailEntries = recipients.map((recipient) => ({
    Destination: {
      ToAddresses: [recipient.email],
    },

    ReplacementEmailContent: {
      ReplacementTemplate: {
        ReplacementTemplateData: JSON.stringify({
          unsubscribe_url: recipient.unsubscribeUrl,
        }),
      },
    },
  }));

  return ses.send(
    new SendBulkEmailCommand({
      FromEmailAddress: FROM_EMAIL,

      DefaultContent: {
        Template: {
          TemplateContent: {
            Subject: SUBJECT,
            Html: htmlTemplate,

            Text: [
              "(Revised) Lost in Translation",
              "",
              "An Early Look at Chapter 3",
              "",
              "Binary: How Everything Becomes Numbers",
              "",
              "Carlos Dario Almonte",
              "",
              "Unsubscribe:",
              "{{unsubscribe_url}}",
            ].join("\n"),
          },

          TemplateData: JSON.stringify({
            unsubscribe_url: "",
          }),
        },
      },

      BulkEmailEntries: bulkEmailEntries,

      ...(CONFIGURATION_SET
        ? { ConfigurationSetName: CONFIGURATION_SET }
        : {}),
    })
  );
}

function getTestEmails() {
  const supportedFlags = ["--emails", "--testemails"];

  const providedFlags = supportedFlags.filter(
    (flag) => process.argv.includes(flag)
  );

  if (providedFlags.length !== 1) {
    return 0
    throw new Error(
      "SAFETY: Specify exactly one of --emails or --testemails."
    );
  }

  const argumentIndex = process.argv.indexOf(providedFlags[0]);
  const value = process.argv[argumentIndex + 1];

  if (!value || value.startsWith("--")) {
    throw new Error("A test email list is required.");
  }

  const emails = value
    .split(",")
    .map(normalizeEmail);

  if (emails.some((email) => !email)) {
    throw new Error("Invalid test email address.");
  }

  return new Set(emails);
}

// --------------------------------------------------
// Main
// --------------------------------------------------

async function main() {
  if (
    !Number.isFinite(BATCH_DELAY_MS) ||
    BATCH_DELAY_MS < 0
  ) {
    throw new Error("Invalid BATCH_DELAY_MS");
  }

  if (!UNSUBSCRIBE_ENDPOINT) {
    throw new Error("UNSUBSCRIBE_ENDPOINT is required");
  }

  const htmlTemplate = readFileSync(HTML_FILE, "utf8");

  if (!htmlTemplate.includes("{{unsubscribe_url}}")) {
    throw new Error(
      "HTML template must contain {{unsubscribe_url}}"
    );
  }

  console.log(`Campaign: ${CAMPAIGN_ID}`);
  console.log(`Contact list: ${CONTACT_LIST}`);
  console.log(`Dry run: ${DRY_RUN}`);

  const testEmails = getTestEmails();

  const contacts = await listAllContacts();

  const eligibleContacts = contacts.filter((contact) => {
    const email = normalizeEmail(contact.EmailAddress);

    if (!email || contact.UnsubscribeAll !== false) {
      return false;
    }

    if (testEmails && !testEmails.has(email)) {
      return false;
    }

    return true;
  });

  if (testEmails) {
    const foundEmails = new Set(
      eligibleContacts.map((contact) =>
        normalizeEmail(contact.EmailAddress)
      )
    );

    const missingEmails = [...testEmails].filter(
      (email) => !foundEmails.has(email)
    );

    if (missingEmails.length > 0) {
      throw new Error(
        `Test recipients are missing or unsubscribed: ${missingEmails.join(", ")}`
      );
    }
  }

  console.log(
    testEmails
      ? `TEST MODE: ${eligibleContacts.length} selected recipients`
      : `FULL CAMPAIGN: ${eligibleContacts.length} recipients`
  );

  console.log(`Total contacts: ${contacts.length}`);
  console.log(`Eligible contacts: ${eligibleContacts.length}`);

  if (DRY_RUN) {
    console.log("Dry run complete. No emails sent.");
    return;
  }

  const previouslySent = loadPreviouslySent();

  const pendingContacts = eligibleContacts.filter(
    (contact) =>
      !previouslySent.has(normalizeEmail(contact.EmailAddress))
  );

  const batches = chunkArray(pendingContacts, BATCH_SIZE);

  let sentCount = 0;
  let failedCount = 0;
  let skippedCount = 0;

  for (let batchIndex = 0; batchIndex < batches.length; batchIndex++) {
    const batch = batches[batchIndex];

    console.log(
      `Processing batch ${batchIndex + 1}/${batches.length}`
    );

    const preparedResults = await Promise.allSettled(
      batch.map((contact) => prepareContact(contact))
    );

    const recipients = [];

    for (let index = 0; index < preparedResults.length; index++) {
      const result = preparedResults[index];

      if (result.status === "fulfilled") {
        if (result.value) {
          recipients.push(result.value);
        } else {
          skippedCount++;
        }
      } else {
        failedCount++;

        console.error("Contact preparation failed:", {
          email: batch[index].EmailAddress,
          error: result.reason?.message,
        });
      }
    }

    if (recipients.length === 0) {
      continue;
    }

    try {
      const result = await sendBulkNewsletter(
        recipients,
        htmlTemplate
      );

      const entryResults = result.BulkEmailEntryResults || [];

      for (let index = 0; index < recipients.length; index++) {
        const recipient = recipients[index];
        const entryResult = entryResults[index];

        if (entryResult?.Status === "SUCCESS") {
          recordSent(
            recipient.email,
            entryResult.MessageId
          );

          sentCount++;

          console.log(`Sent: ${recipient.email}`);
        } else {
          failedCount++;

          console.error(`Failed: ${recipient.email}`, {
            status: entryResult?.Status,
            error: entryResult?.Error,
          });
        }
      }

    } catch (error) {
      failedCount += recipients.length;

      console.error("Bulk batch failed:", {
        batch: batchIndex + 1,
        error: error.message,
      });
    }

    if (batchIndex < batches.length - 1) {
      await sleep(BATCH_DELAY_MS);
    }
  }

  console.log("\nCampaign complete");

  console.log({
    total: contacts.length,
    eligible: eligibleContacts.length,
    sent: sentCount,
    failed: failedCount,
    skipped: skippedCount,
  });
}

main().catch((error) => {
  console.error("Campaign failed:", error);
  process.exitCode = 1;
});