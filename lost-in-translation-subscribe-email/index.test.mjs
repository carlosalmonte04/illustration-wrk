import assert from "node:assert/strict";
import test from "node:test";
import {
  buildConfirmationEmail,
  buildUnsubscribeUrl,
  hashUnsubscribeToken,
  handler,
  isInvalidRecaptchaAssessmentResponse,
  isRecaptchaAssessmentValid,
  normalizeEmail,
  parseRecaptchaApiKeySecret,
} from "./index.mjs";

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

test("confirmation email embeds the logo and custom unsubscribe link", () => {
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

  assert.match(message, /To: reader@example\.com/);
  assert.match(message, /Content-Type: multipart\/related; type="multipart\/alternative"/);
  assert.match(html, /src="cid:book-logo"/);
  assert.match(message, /Content-ID: <book-logo>/);
  assert.match(html, /href="https:\/\/api\.example\.com\/unsubscribe-email\?email=reader%40example\.com&amp;token=token"/);
});
