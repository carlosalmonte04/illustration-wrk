
import {
  S3Client,
  GetObjectCommand
} from "@aws-sdk/client-s3";

import {
  SESClient,
  SendRawEmailCommand
} from "@aws-sdk/client-ses";

import { simpleParser } from "mailparser";
import nodemailer from "nodemailer";

const AWS_REGION = "us-east-1";

const SOURCE_EMAIL = "info@carlos-almonte.com";
const DESTINATION_EMAIL = "c.darioalmonte@gmail.com";
const EMAIL_BUCKET = "carlosalmontebrandemail";

const s3Client = new S3Client({
  region: AWS_REGION
});

const sesClient = new SESClient({
  region: AWS_REGION
});

const mailTransport = nodemailer.createTransport({
  streamTransport: true,
  buffer: true,
  newline: "windows"
});

const escapeHtml = (value = "") =>
  value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);

export const handler = async (event) => {
  for (const record of event.Records ?? []) {
    if (record.eventSource !== "aws:s3") {
      throw new Error("Expected an S3 event");
    }

    const bucketName = record.s3.bucket.name;

    const objectKey = decodeURIComponent(
      record.s3.object.key.replace(/\+/g, " ")
    );

    if (bucketName !== EMAIL_BUCKET) {
      throw new Error(`Unexpected bucket: ${bucketName}`);
    }

    console.log("Processing incoming email:", objectKey);

    const objectResponse = await s3Client.send(
      new GetObjectCommand({
        Bucket: bucketName,
        Key: objectKey
      })
    );

    const originalEmail = Buffer.from(
      await objectResponse.Body.transformToByteArray()
    );

    const parsedEmail = await simpleParser(originalEmail);

    const originalSubject = parsedEmail.subject || "No subject";

    const originalRecipients =
      parsedEmail.to?.value
        ?.map((recipient) => recipient.address)
        .filter(Boolean) ?? [];

    const originalRecipient =
      originalRecipients.join(", ") || "Unknown";

    const textBody = [
      "[FORWARDED]",
      `Original recipient: ${originalRecipient}`,
      "",
      parsedEmail.text || ""
    ].join("\r\n");

    const forwardingHeader = `
      <div style="font-family: Arial, sans-serif;">
        <strong>[FORWARDED]</strong>
        <p>Original recipient: ${escapeHtml(originalRecipient)}</p>
        <hr style="border: 0; border-top: 1px solid #ccc;">
      </div>
    `;

    const htmlBody = parsedEmail.html
      ? `${forwardingHeader}${parsedEmail.html}`
      : `${forwardingHeader}<pre>${escapeHtml(parsedEmail.text || "")}</pre>`;

    const attachments = (parsedEmail.attachments || []).map(
      (attachment) => ({
        filename: attachment.filename || "attachment",
        content: attachment.content,
        contentType: attachment.contentType,
        contentDisposition:
          attachment.contentDisposition ||
          (attachment.cid ? "inline" : "attachment"),
        ...(attachment.cid ? { cid: attachment.cid } : {})
      })
    );

    try {

      const email = await mailTransport.sendMail({
        from: SOURCE_EMAIL,
        to: DESTINATION_EMAIL,
        subject: `Fwd: ${originalSubject}`,
        text: textBody,
        html: htmlBody,
        attachments
      });

      const response = await sesClient.send(
        new SendRawEmailCommand({
          Source: SOURCE_EMAIL,
          Destinations: [DESTINATION_EMAIL],
          RawMessage: {
            Data: email.message
          }
        })
      );

      console.log("SES accepted forwarded email:", {
        messageId: response.MessageId,
        originalSubject,
        originalRecipient,
        attachmentCount: attachments.length,
        destination: DESTINATION_EMAIL
      });

    } catch (error) {
      console.error("EMAIL FORWARDING FAILED:", {
        name: error.name,
        message: error.message,
        code: error.Code,
        metadata: error.$metadata
      });

      throw error;
    }
  }

  return {
    statusCode: 200,
    body: "Email forwarding completed"
  };
};
