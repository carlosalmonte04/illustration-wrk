import assert from "node:assert/strict";
import test from "node:test";
import {
  buildConfirmationEmail,
  buildUnsubscribeUrl,
  createSesFeedbackHandler,
  createSignupHandler,
  hashUnsubscribeToken,
  handler,
  isInvalidRecaptchaAssessmentResponse,
  isRecaptchaAssessmentValid,
  normalizeEmail,
  parseRecaptchaApiKeySecret,
} from "./index.mjs";

process.env.UNSUBSCRIBE_ENDPOINT = "https://api.example.com/unsubscribe-email";

test("normalizes valid email addresses and rejects invalid input", () => {
  assert.equal(normalizeEmail("  Reader@Example.com "), "reader@example.com");
  assert.equal(normalizeEmail("not-an-email"), null);
  assert.equal(normalizeEmail("x".repeat(256) + "@example.com"), null);
});

test("builds an unsubscribe URL and hashes its token for SES contact storage", () => {
  const token = "test-token";
  const url = new URL(buildUnsubscribeUrl(
    "reader+tag@example.com",
    token,
    "https://api.example.com/unsubscribe-email",
  ));

  assert.equal(url.pathname, "/unsubscribe-email");
  assert.equal(url.searchParams.get("email"), "reader+tag@example.com");
  assert.equal(url.searchParams.get("token"), token);
  assert.equal(
    hashUnsubscribeToken(token),
    "4c5dc9b7708905f77f5e5d16316b5dfb425e68cb326dcd55a860e90a7707031e",
  );
  assert.throws(
    () => buildUnsubscribeUrl("reader@example.com", token, "http://api.example.com/unsubscribe-email"),
    /HTTPS/,
  );
});

test("reCAPTCHA assessments require a valid token from an allowed hostname", () => {
  assert.equal(isRecaptchaAssessmentValid({
    tokenProperties: { valid: true, hostname: "booklostintranslation.com" },
  }), true);
  assert.equal(isRecaptchaAssessmentValid({
    tokenProperties: { valid: true, hostname: "CARLOS-ALMONTE.COM" },
  }), true);
  assert.equal(isRecaptchaAssessmentValid({
    tokenProperties: { valid: true, hostname: "LOCALHOST" },
  }), true);
  assert.equal(isRecaptchaAssessmentValid({
    tokenProperties: { valid: false, hostname: "booklostintranslation.com" },
  }), false);
  assert.equal(isRecaptchaAssessmentValid({
    tokenProperties: { valid: true, hostname: "attacker.example" },
  }), false);
  assert.equal(isRecaptchaAssessmentValid({
    tokenProperties: { valid: true, hostname: 123 },
  }), false);
});

test("malformed reCAPTCHA tokens are rejected as invalid, not as service outages", () => {
  assert.equal(isInvalidRecaptchaAssessmentResponse(400, {
    error: { status: "INVALID_ARGUMENT", message: "The token is invalid or expired." },
  }), true);
  assert.equal(isInvalidRecaptchaAssessmentResponse(400, {
    error: { status: "INVALID_ARGUMENT", message: "API key not valid." },
  }), false);
  assert.equal(isInvalidRecaptchaAssessmentResponse(403, {
    error: { status: "INVALID_ARGUMENT", message: "The token is invalid." },
  }), false);
  assert.equal(isInvalidRecaptchaAssessmentResponse(400, {
    error: { status: "PERMISSION_DENIED", message: "The token is invalid." },
  }), false);
});

test("reads the API key from the configured Secrets Manager JSON field", () => {
  assert.equal(parseRecaptchaApiKeySecret(
    '{"LOST_IN_TRANSLATION_CAPTCHA_KEY":" api-key-value "}',
  ), "api-key-value");
  assert.throws(
    () => parseRecaptchaApiKeySecret('{"OTHER_KEY":"value"}'),
    /LOST_IN_TRANSLATION_CAPTCHA_KEY/,
  );
  assert.throws(
    () => parseRecaptchaApiKeySecret("not-json"),
    /JSON object/,
  );
});

test("signup requests require a Google reCAPTCHA token", async () => {
  const result = await handler({
    body: JSON.stringify({
      action: "subscribe",
      email: "reader@example.com",
    }),
  });

 assert.equal(result.statusCode, 400);
 assert.equal(JSON.parse(result.body).message, "Please complete the Google reCAPTCHA check.");
});

test("the legacy custom CAPTCHA challenge action is rejected", async () => {
 const result = await handler({
   body: JSON.stringify({
     action: "challenge",
     email: "reader@example.com",
   }),
 });

 assert.equal(result.statusCode, 400);
 assert.equal(JSON.parse(result.body).message, "Invalid signup action.");
});

test("confirmation email embeds the banner, author portrait, and custom unsubscribe link", () => {
  const unsubscribeUrl = "https://api.example.com/unsubscribe-email?email=reader%40example.com&token=token";
  const message = buildConfirmationEmail(
    "sender@example.com",
    "reader@example.com",
    unsubscribeUrl,
  ).toString("utf8");
  const encodedHtml = message.match(
    /Content-Type: text\/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)\r\n------=_LostTranslationAlternative_/,
  )?.[1];
  assert.ok(encodedHtml);
  const html = Buffer.from(encodedHtml.replace(/\r\n/g, ""), "base64").toString("utf8");

  assert.match(message, /From: "Lost in Translation" <sender@example\.com>/);
  assert.match(message, /To: reader@example\.com/);
  assert.match(message, /Content-Type: multipart\/related; type="multipart\/alternative"/);
  assert.match(html, /src="cid:email-banner"/);
  const bannerImageTag = html.match(/<img src="cid:email-banner"[^>]*>/)?.[0];
  assert.ok(bannerImageTag);
  assert.doesNotMatch(bannerImageTag, /border-radius/i);
  assert.doesNotMatch(html, /max-width:560px;background:#fff;border-radius:/);
  assert.match(html, /font-family:Inter, ui-sans-serif, system-ui, sans-serif/);
  assert.match(message, /Content-ID: <email-banner>/);
  assert.match(message, /name="email-banner\.jpg"/);
  assert.match(html, /src="cid:author-portrait"/);
  assert.match(html, /border-radius:50%/);
  assert.match(message, /Content-ID: <author-portrait>/);
  assert.match(message, /name="carlos-almonte-portrait\.jpg"/);
  assert.match(html, /href="https:\/\/api\.example\.com\/unsubscribe-email\?email=reader%40example\.com&amp;token=token"/);
});

test("retries the welcome email for an existing contact without resending the admin notice", async () => {
  const previousTokenHash = hashUnsubscribeToken("previous-token");
  const updates = [];
  const emailRequests = [];
  const sesClient = {
    async send(command) {
      switch (command.constructor.name) {
        case "CreateContactCommand":
          throw Object.assign(new Error("Already exists"), { name: "AlreadyExistsException" });
        case "GetContactCommand":
          return {
            AttributesData: JSON.stringify({
              unsubscribeTokenHash: previousTokenHash,
              preference: "preserved",
            }),
            UnsubscribeAll: false,
          };
        case "UpdateContactCommand":
          updates.push(command.input);
          return {};
        case "SendEmailCommand":
          emailRequests.push(command.input);
          return {};
        default:
          throw new Error(`Unexpected SES command: ${command.constructor.name}`);
      }
    },
  };
  const signup = createSignupHandler({
    sesClient,
    verifyRecaptcha: async () => true,
    contactListName: "LostInTranslation",
    fromAddress: "sender@example.com",
    adminAddress: "admin@example.com",
  });

  const result = await signup({
    body: JSON.stringify({
      action: "subscribe",
      email: "reader@example.com",
      recaptchaToken: "valid-test-token",
    }),
  });

  assert.equal(result.statusCode, 200);
  assert.equal(emailRequests.length, 1);
  assert.deepEqual(emailRequests[0].Destination.ToAddresses, ["reader@example.com"]);
  assert.equal(updates.length, 2);
  const preparedAttributes = JSON.parse(updates[0].AttributesData);
  assert.equal(preparedAttributes.preference, "preserved");
  assert.ok(JSON.parse(preparedAttributes.unsubscribeTokenHashes).includes(previousTokenHash));
  assert.equal(preparedAttributes.welcomeEmailSent, "false");
  assert.equal(updates[1].AttributesData.includes('"welcomeEmailSent":"true"'), true);
});

test("sends the reader welcome and admin notification for a new contact", async () => {
  const emailRequests = [];
  const updates = [];
  const sesClient = {
    async send(command) {
      if (command.constructor.name === "SendEmailCommand") {
        emailRequests.push(command.input);
      } else if (command.constructor.name === "UpdateContactCommand") {
        updates.push(command.input);
      }
      return {};
    },
  };
  const signup = createSignupHandler({
    sesClient,
    verifyRecaptcha: async () => true,
    contactListName: "LostInTranslation",
    fromAddress: "sender@example.com",
    adminAddress: "admin@example.com",
  });

  const result = await signup({
    body: JSON.stringify({
      action: "subscribe",
      email: "reader@example.com",
      recaptchaToken: "valid-test-token",
    }),
  });

  assert.equal(result.statusCode, 200);
  assert.deepEqual(emailRequests.map((request) => request.Destination.ToAddresses[0]), [
    "reader@example.com",
    "admin@example.com",
  ]);
  assert.deepEqual(emailRequests.map((request) => request.FromEmailAddress), [
    "sender@example.com",
    "sender@example.com",
  ]);
  assert.deepEqual(emailRequests[0].ReplyToAddresses, ["admin@example.com"]);
  assert.equal(JSON.parse(updates[0].AttributesData).welcomeEmailSent, "true");
});

test("adds the configured SES event set only to the reader welcome email", async () => {
  const emailRequests = [];
  const sesClient = {
    async send(command) {
      if (command.constructor.name === "SendEmailCommand") {
        emailRequests.push(command.input);
      }
      return {};
    },
  };
  const signup = createSignupHandler({
    sesClient,
    verifyRecaptcha: async () => true,
    contactListName: "LostInTranslation",
    fromAddress: "sender@example.com",
    adminAddress: "admin@example.com",
    configurationSetName: "LostInTranslationEvents",
  });

  const result = await signup({
    body: JSON.stringify({
      action: "subscribe",
      email: "reader@example.com",
      recaptchaToken: "valid-test-token",
    }),
  });

  assert.equal(result.statusCode, 200);
  assert.equal(emailRequests[0].ConfigurationSetName, "LostInTranslationEvents");
  assert.equal(emailRequests[1].ConfigurationSetName, undefined);
});

test("permanent SES bounces mark contacts unsubscribed and preserve attributes", async () => {
  const updates = [];
  const attributesData = JSON.stringify({ welcomeEmailSent: "true" });
  const feedbackHandler = createSesFeedbackHandler({
    contactListName: "LostInTranslation",
    sesClient: {
      async send(command) {
        if (command.constructor.name === "GetContactCommand") {
          return { UnsubscribeAll: false, AttributesData: attributesData };
        }
        if (command.constructor.name === "UpdateContactCommand") {
          updates.push(command.input);
          return {};
        }
        throw new Error(`Unexpected SES command: ${command.constructor.name}`);
      },
    },
  });

  await feedbackHandler({
    Records: [{
      EventSource: "aws:sns",
      Sns: {
        Message: JSON.stringify({
          eventType: "Bounce",
          bounce: {
            bounceType: "Permanent",
            bouncedRecipients: [{ emailAddress: "Reader@Example.com" }],
          },
        }),
      },
    }],
  });

  assert.deepEqual(updates, [{
    ContactListName: "LostInTranslation",
    EmailAddress: "reader@example.com",
    UnsubscribeAll: true,
    AttributesData: attributesData,
  }]);
});

test("transient SES bounces do not change contact subscription state", async () => {
  const commands = [];
  const feedbackHandler = createSesFeedbackHandler({
    contactListName: "LostInTranslation",
    sesClient: {
      async send(command) {
        commands.push(command);
        return {};
      },
    },
  });

  await feedbackHandler({
    Records: [{
      EventSource: "aws:sns",
      Sns: {
        Message: JSON.stringify({
          notificationType: "Bounce",
          bounce: {
            bounceType: "Transient",
            bouncedRecipients: [{ emailAddress: "reader@example.com" }],
          },
        }),
      },
    }],
  });

  assert.deepEqual(commands, []);
});

test("SES complaints mark contacts unsubscribed", async () => {
  const updates = [];
  const feedbackHandler = createSesFeedbackHandler({
    contactListName: "LostInTranslation",
    sesClient: {
      async send(command) {
        if (command.constructor.name === "GetContactCommand") {
          return { UnsubscribeAll: false };
        }
        if (command.constructor.name === "UpdateContactCommand") {
          updates.push(command.input);
          return {};
        }
        throw new Error(`Unexpected SES command: ${command.constructor.name}`);
      },
    },
  });

  await feedbackHandler({
    Records: [{
      EventSource: "aws:sns",
      Sns: {
        Message: JSON.stringify({
          notificationType: "Complaint",
          complaint: {
            complainedRecipients: [{ emailAddress: "reader@example.com" }],
          },
        }),
      },
    }],
  });

  assert.deepEqual(updates, [{
    ContactListName: "LostInTranslation",
    EmailAddress: "reader@example.com",
    UnsubscribeAll: true,
  }]);
});

test("duplicate SES feedback leaves an already-unsubscribed contact unchanged", async () => {
  const commandNames = [];
  const feedbackHandler = createSesFeedbackHandler({
    contactListName: "LostInTranslation",
    sesClient: {
      async send(command) {
        commandNames.push(command.constructor.name);
        if (command.constructor.name === "GetContactCommand") {
          return { UnsubscribeAll: true };
        }
        return {};
      },
    },
  });
  const event = {
    Records: [{
      EventSource: "aws:sns",
      Sns: {
        Message: JSON.stringify({
          eventType: "Complaint",
          complaint: {
            complainedRecipients: [{ emailAddress: "reader@example.com" }],
          },
        }),
      },
    }],
  };

  await feedbackHandler(event);
  await feedbackHandler(event);

  assert.deepEqual(commandNames, ["GetContactCommand", "GetContactCommand"]);
});

test("does not resend the welcome email after it was recorded as sent", async () => {
  const commands = [];
  const sesClient = {
    async send(command) {
      commands.push(command);
      if (command.constructor.name === "CreateContactCommand") {
        throw Object.assign(new Error("Already exists"), { name: "AlreadyExistsException" });
      }
      if (command.constructor.name === "GetContactCommand") {
        return {
          AttributesData: JSON.stringify({ welcomeEmailSent: "true" }),
          UnsubscribeAll: false,
        };
      }
      throw new Error(`Unexpected SES command: ${command.constructor.name}`);
    },
  };
  const signup = createSignupHandler({
    sesClient,
    verifyRecaptcha: async () => true,
    contactListName: "LostInTranslation",
    fromAddress: "sender@example.com",
    adminAddress: "admin@example.com",
  });

  const result = await signup({
    body: JSON.stringify({
      action: "subscribe",
      email: "reader@example.com",
      recaptchaToken: "valid-test-token",
    }),
  });

  assert.equal(result.statusCode, 200);
  assert.deepEqual(commands.map((command) => command.constructor.name), [
    "CreateContactCommand",
    "GetContactCommand",
  ]);
});
