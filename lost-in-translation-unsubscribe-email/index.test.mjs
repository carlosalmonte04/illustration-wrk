import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { createUnsubscribeHandler, isUnsubscribeTokenValid } from "./index.mjs";

const token = "A".repeat(43);

function contact(overrides = {}) {
  return {
    AttributesData: JSON.stringify({
      unsubscribeTokenHash: createHash("sha256").update(token).digest("hex"),
    }),
    UnsubscribeAll: false,
    ...overrides,
  };
}

function event(overrides = {}) {
  return {
    queryStringParameters: { email: "Reader@example.com", token },
    requestContext: { http: { method: "GET" } },
    ...overrides,
  };
}

test("validates only the stored token hash", () => {
  assert.equal(isUnsubscribeTokenValid(token, contact().AttributesData), true);
  assert.equal(isUnsubscribeTokenValid("B".repeat(43), contact().AttributesData), false);
  assert.equal(isUnsubscribeTokenValid("invalid", contact().AttributesData), false);
  assert.equal(isUnsubscribeTokenValid(token, "not-json"), false);
});

test("keeps older unsubscribe tokens valid after a welcome-email retry", () => {
  const previousToken = "B".repeat(43);
  const attributesData = JSON.stringify({
    unsubscribeTokenHashes: JSON.stringify([
      createHash("sha256").update(previousToken).digest("hex"),
    ]),
  });

  assert.equal(isUnsubscribeTokenValid(previousToken, attributesData), true);
});

test("valid unsubscribe request updates SES and returns a success page", async () => {
  const commands = [];
  process.env.SES_FROM_EMAIL = "sender@email.com"
  process.env.SES_ADMIN_EMAIL = "receiver@email.com";
  const handler = createUnsubscribeHandler({
    contactListName: "LostInTranslation",
    sesClient: {
      async send(command) {
        commands.push(command);
        return commands.length === 1 ? contact() : {};
      },
    },
  });

  const result = await handler(event());

  assert.equal(result.statusCode, 200);
  assert.match(result.body, /successfully unsubscribed/i);
  assert.deepEqual(commands.map((command) => command.constructor.name), [
    "GetContactCommand",
    "UpdateContactCommand",
    "SendEmailCommand"
  ]);
  assert.equal(commands[0].input.EmailAddress, "reader@example.com");
  assert.equal(commands[1].input.UnsubscribeAll, true);
  assert.equal(result.headers["content-type"], "text/html; charset=utf-8");
  assert.equal(result.headers["referrer-policy"], "no-referrer");
});

test("invalid or already used unsubscribe links do not change SES", async () => {
  let updateCalls = 0;
  const handler = createUnsubscribeHandler({
    contactListName: "LostInTranslation",
    sesClient: {
      async send(command) {
        if (command.constructor.name === "GetContactCommand") {
          return contact({ UnsubscribeAll: true });
        }
        updateCalls += 1;
        return {};
      },
    },
  });

  const invalid = await handler(event({
    queryStringParameters: { email: "reader@example.com", token: "B".repeat(43) },
  }));
  const alreadyUnsubscribed = await handler(event());

  assert.equal(invalid.statusCode, 400);
  assert.match(invalid.body, /No changes were made/);
  assert.equal(alreadyUnsubscribed.statusCode, 200);
  assert.match(alreadyUnsubscribed.body, /already unsubscribed/i);
  assert.equal(updateCalls, 0);
});

test("rejects non-GET requests", async () => {
  const handler = createUnsubscribeHandler({ contactListName: "LostInTranslation" });
  const result = await handler(event({
    requestContext: { http: { method: "POST" } },
  }));

  assert.equal(result.statusCode, 405);
  assert.match(result.body, /open the unsubscribe link from your email/i);
});
